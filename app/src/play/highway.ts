/**
 * The falling-note highway: one PixiJS canvas, pooled sprites, no React. The render loop reads `session.now()` once per frame
 * and mutates Pixi objects; the only things that reach it from outside are session events (judgments, pedal) and setters.
 * Colours come from the `--kt-color-*` custom properties, read at start and again when the theme changes.
 */
// Pixi builds shaders with new Function by default; the desktop CSP forbids eval, so use its CSP-safe implementation.
import 'pixi.js/unsafe-eval';
import { Application, BitmapText, Color, Container, Graphics, NineSliceSprite, Sprite, Texture } from 'pixi.js';
import type { ChartNote, Judgment, PedalSpan, Session, SessionEvent } from '../core';
import { formatPitchLabel, keyGeometry } from '../components/Keyboard';

export type NoteLabels = 'finger' | 'note' | 'solfege_fixed' | 'solfege_movable' | 'scale' | 'octave_c' | 'none';
export type HitEffectStyle = 'minimal' | 'sparks';

export const MIN_SPAN_MS = 1500;
export const MAX_SPAN_MS = 6000;
export const DEFAULT_SPAN_MS = 3000;

const MIN_NOTE_PX = 8;
const FINGER_MIN_WIDTH_PX = 14;
const FLASH_MS = 110;
const FADE_MS = 340;
const PAST_MS = 200;
const PEDAL_LANE_W = 8;
const SPARK_LIFE_MS = 300;
const SPARKS_PER_HIT = 7;
const JUDGE_INDEX: Record<Judgment, number> = { perfect: 0, great: 1, good: 2, miss: 3 };

export interface HighwayOptions {
  host: HTMLElement;
  session: Session;
  /** Keyboard range (inclusive MIDI notes). Must match the on-screen keyboard exactly. */
  from: number;
  to: number;
  /** Which notes the player has to hit. Others are drawn dimmer. */
  isPlayable: (n: ChartNote) => boolean;
  labels: NoteLabels;
  tonic?: number;
  hitEffect?: HitEffectStyle;
  spanMs?: number;
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const colour = (name: string) => new Color(css(name) || '#888888').toNumber();

interface Palette {
  lane: number;
  bar: number;
  hit: number;
  left: number;
  right: number;
  background: number;
  onNote: number;
  judge: [number, number, number, number];
}

function readPalette(): Palette {
  return {
    lane: colour('--kt-color-highway-lane'),
    bar: colour('--kt-color-border'),
    hit: colour('--kt-color-accent'),
    left: colour('--kt-color-hand-left'),
    right: colour('--kt-color-hand-right'),
    background: colour('--kt-color-hand-background'),
    onNote: colour('--kt-color-on-note'),
    judge: [colour('--kt-color-judge-perfect'), colour('--kt-color-judge-great'), colour('--kt-color-judge-good'), colour('--kt-color-judge-miss')],
  };
}

interface Spark {
  sprite: Sprite;
  born: number;
  x0: number;
  vx: number;
  vy: number;
  tint: number;
}

export class Highway {
  private app: Application;
  private destroyed = false;
  private ready = false;
  private readonly notes: ChartNote[];
  private readonly pedals: PedalSpan[];
  private readonly starts: Float64Array;
  private readonly ends: Float64Array;
  private readonly fx: Float32Array; // left edge as a fraction of the width, -1 = not on the keyboard
  private readonly fw: Float32Array;
  private readonly playable: Uint8Array;
  private readonly labelText: string[];
  private maxDur = 0;
  private readonly fxKind: Int8Array;
  private readonly fxAt: Float64Array;
  private pal: Palette = readPalette();
  private span: number;
  private labels: NoteLabels;
  private tonic: number;
  private hitEffect: HitEffectStyle;
  private livePedal = false;
  private noteTex!: Texture;
  private lanes: number[] = []; // x fractions of lane lines (every C and F)
  private layers!: { lanes: Container; bars: Container; pedals: Container; notes: Container; labels: Container; sparks: Container; hit: Sprite; pedalMarker: Sprite };
  private lanePool: Sprite[] = [];
  private barPool: Sprite[] = [];
  private pedalPool: Sprite[] = [];
  private notePool: NineSliceSprite[] = [];
  private labelPool: BitmapText[] = [];
  private sparkPool: Spark[] = [];
  private labelShown: string[] = [];
  private usedNotes = 0;
  private usedLabels = 0;
  private usedBars = 0;
  private usedPedals = 0;
  private lastW = 0;
  private lastH = 0;
  private off: (() => void) | null = null;
  private mo: MutationObserver | null = null;
  private mq: MediaQueryList | null = null;
  private rmq: MediaQueryList | null = null;
  private reducedMotion = false;
  private onTheme = () => {
    this.pal = readPalette();
    this.lastW = 0; // repaints the lane lines
  };

  private constructor(private readonly o: HighwayOptions) {
    this.app = new Application();
    this.notes = o.session.info.notes;
    this.pedals = o.session.info.pedals ?? [];
    this.tonic = o.tonic ?? o.session.info.tonic ?? 0;
    this.hitEffect = o.hitEffect ?? 'sparks';
    const n = this.notes.length;
    this.starts = new Float64Array(n);
    this.ends = new Float64Array(n);
    this.fx = new Float32Array(n);
    this.fw = new Float32Array(n);
    this.playable = new Uint8Array(n);
    this.labelText = new Array<string>(n).fill('');
    this.fxKind = new Int8Array(n).fill(-1);
    this.fxAt = new Float64Array(n);
    this.span = o.spanMs ?? DEFAULT_SPAN_MS;
    this.labels = o.labels;
    let maxDur = 0;
    for (const note of this.notes) maxDur = Math.max(maxDur, note.durMs);
    this.maxDur = maxDur;
    this.notes.forEach((note, i) => {
      this.starts[i] = note.startMs;
      this.ends[i] = note.startMs + note.durMs;
      this.playable[i] = o.isPlayable(note) ? 1 : 0;
    });
    this.rebuildLabels();
    this.applyRange(o.from, o.to);
  }

  /** Places every note and lane line on the keys of [from, to]. Same geometry as the on-screen keyboard (keyGeometry). */
  private applyRange(from: number, to: number) {
    const { keys } = keyGeometry(from, to);
    const byMidi = new Map(keys.map((k) => [k.midi, k]));
    this.notes.forEach((note, i) => {
      const k = byMidi.get(note.pitch);
      this.fx[i] = k ? k.left / 100 : -1;
      this.fw[i] = k ? k.width / 100 : 0;
    });
    this.lanes = [];
    for (const k of keys) {
      if (!k.black && (k.midi % 12 === 0 || k.midi % 12 === 5)) this.lanes.push(k.left / 100);
    }
    this.lastW = 0; // repaints the lane lines
  }

  /** Zoom: show another key range (the on-screen keyboard changes to the same one). */
  setRange(from: number, to: number) {
    this.applyRange(from, to);
  }

  setHitEffect(style: HitEffectStyle) {
    this.hitEffect = style;
  }

  static async create(o: HighwayOptions): Promise<Highway> {
    const h = new Highway(o);
    await h.init();
    return h;
  }

  private rebuildLabels() {
    for (let i = 0; i < this.notes.length; i++) {
      const n = this.notes[i]!;
      if (!this.playable[i] || this.labels === 'none') {
        this.labelText[i] = '';
      } else if (this.labels === 'finger') {
        this.labelText[i] = n.finger ? String(n.finger) : '';
      } else {
        this.labelText[i] = formatPitchLabel(n.pitch, this.labels, this.tonic);
      }
    }
  }

  private async init() {
    await this.app.init({
      resizeTo: this.o.host,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl',
    });
    if (this.destroyed) {
      this.app.destroy(true, { children: true });
      return;
    }
    this.o.host.appendChild(this.app.canvas);
    this.app.canvas.style.display = 'block';
    this.app.canvas.setAttribute('aria-hidden', 'true');

    const g = new Graphics();
    g.roundRect(0, 0, 32, 32, 9).fill(0xffffff);
    this.noteTex = this.app.renderer.generateTexture({ target: g, resolution: 2 });
    g.destroy();

    const lanes = new Container();
    const bars = new Container();
    const pedals = new Container();
    const notes = new Container();
    const labels = new Container();
    const sparks = new Container();
    const hit = new Sprite(Texture.WHITE);
    const pedalMarker = new Sprite(Texture.WHITE);
    pedalMarker.width = PEDAL_LANE_W;
    pedalMarker.height = 10;
    pedalMarker.x = 2;
    pedalMarker.visible = false;
    this.app.stage.addChild(lanes, bars, pedals, notes, labels, sparks, hit, pedalMarker);
    this.layers = { lanes, bars, pedals, notes, labels, sparks, hit, pedalMarker };

    this.off = this.o.session.subscribe((e) => this.onEvent(e));
    this.mo = new MutationObserver(this.onTheme);
    this.mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    this.mq = window.matchMedia('(prefers-color-scheme: dark)');
    this.mq.addEventListener('change', this.onTheme);
    this.rmq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.rmq.matches;
    this.rmq.addEventListener('change', () => {
      this.reducedMotion = this.rmq?.matches ?? false;
    });
    this.app.ticker.add(this.frame);
    this.ready = true;
  }

  setSpan(ms: number) {
    this.span = Math.max(MIN_SPAN_MS, Math.min(MAX_SPAN_MS, ms));
  }
  getSpan() {
    return this.span;
  }
  setLabels(l: NoteLabels) {
    this.labels = l;
    this.rebuildLabels();
    this.labelShown.fill('');
  }

  private spawnSparks(noteId: number, judgeIdx: number) {
    if (this.hitEffect !== 'sparks' || this.reducedMotion || !this.ready) return;
    const fx = this.fx[noteId];
    const fw = this.fw[noteId];
    if (fx === undefined || fw === undefined || fx < 0) return;
    const W = this.app.screen.width;
    const cx = (fx + fw / 2) * W;
    const now = performance.now();
    const tint = this.pal.judge[judgeIdx]!;
    for (let k = 0; k < SPARKS_PER_HIT; k++) {
      let sp = this.sparkPool.find((p) => !p.sprite.visible);
      if (!sp) {
        const sprite = new Sprite(Texture.WHITE);
        sprite.width = 4;
        sprite.height = 4;
        sprite.anchor.set(0.5, 0.5);
        this.layers.sparks.addChild(sprite);
        sp = { sprite, born: 0, x0: 0, vx: 0, vy: 0, tint };
        this.sparkPool.push(sp);
      }
      const spread = (k - (SPARKS_PER_HIT - 1) / 2) / SPARKS_PER_HIT;
      sp.born = now;
      sp.x0 = cx;
      sp.vx = spread * 140 + (Math.random() - 0.5) * 35;
      sp.vy = -(75 + Math.random() * 95);
      sp.tint = tint;
      sp.sprite.tint = tint;
      sp.sprite.visible = true;
    }
  }

  private onEvent(e: SessionEvent) {
    if (e.type === 'pedal') {
      this.livePedal = e.down;
      return;
    }
    if (e.type !== 'judged') return;
    const idx = JUDGE_INDEX[e.judgment];
    this.fxKind[e.noteId] = idx;
    this.fxAt[e.noteId] = performance.now();
    if (idx < 3) this.spawnSparks(e.noteId, idx);
  }

  /* ------------------------------------------------------------ pools */

  private note(k: number): NineSliceSprite {
    let s = this.notePool[k];
    if (!s) {
      s = new NineSliceSprite({ texture: this.noteTex, leftWidth: 9, rightWidth: 9, topHeight: 9, bottomHeight: 9 });
      this.layers.notes.addChild(s);
      this.notePool.push(s);
    }
    return s;
  }
  private label(k: number): BitmapText {
    let s = this.labelPool[k];
    if (!s) {
      s = new BitmapText({ text: '', style: { fontFamily: css('--kt-font-sans') || 'sans-serif', fontSize: 14, fontWeight: '700', fill: 0xffffff } });
      s.anchor.set(0.5, 0.5);
      this.layers.labels.addChild(s);
      this.labelPool.push(s);
      this.labelShown.push('');
    }
    return s;
  }
  private bar(k: number): Sprite {
    let s = this.barPool[k];
    if (!s) {
      s = new Sprite(Texture.WHITE);
      s.height = 1;
      this.layers.bars.addChild(s);
      this.barPool.push(s);
    }
    return s;
  }
  private pedalBar(k: number): Sprite {
    let s = this.pedalPool[k];
    if (!s) {
      s = new Sprite(Texture.WHITE);
      s.x = 2;
      s.width = PEDAL_LANE_W;
      this.layers.pedals.addChild(s);
      this.pedalPool.push(s);
    }
    return s;
  }

  private layoutLanes(W: number, H: number) {
    const lanes = this.layers.lanes;
    while (this.lanePool.length < this.lanes.length) {
      const s = new Sprite(Texture.WHITE);
      s.width = 1;
      lanes.addChild(s);
      this.lanePool.push(s);
    }
    this.lanePool.forEach((s, i) => (s.visible = i < this.lanes.length)); // a narrower range uses fewer lines
    this.lanes.forEach((x, i) => {
      const s = this.lanePool[i]!;
      s.x = Math.round(x * W);
      s.y = 0;
      s.height = H;
      s.tint = this.pal.lane;
    });
    this.layers.hit.tint = this.pal.hit;
    this.layers.hit.width = W;
    this.layers.hit.height = 3;
    this.layers.hit.y = H - 3;
    this.layers.pedalMarker.y = H - 12;
    this.lastW = W;
    this.lastH = H;
  }

  /* ------------------------------------------------------------ the frame */

  private frame = () => {
    if (!this.ready || this.destroyed) return;
    const W = this.app.screen.width;
    const H = this.app.screen.height;
    if (W !== this.lastW || H !== this.lastH) this.layoutLanes(W, H);
    const s = this.o.session;
    const t = s.now();
    const ppm = H / this.span;
    const wall = performance.now();
    const pal = this.pal;
    this.layers.hit.alpha = s.state() === 'waiting' ? 0.55 + 0.45 * Math.sin(wall / 160) : 1;

    // bar lines
    const bars = s.info.barsMs;
    let b = 0;
    for (let i = 0; i < bars.length; i++) {
      const bt = bars[i]!;
      if (bt < t - PAST_MS) continue;
      if (bt > t + this.span) break;
      const sp = this.bar(b++);
      sp.visible = true;
      sp.width = W;
      sp.tint = pal.bar;
      sp.y = H - (bt - t) * ppm;
    }
    for (let i = b; i < this.usedBars; i++) this.barPool[i]!.visible = false;
    this.usedBars = b;

    // sustain pedal lane (CC64 spans along left edge + active marker at hit line)
    let pCount = 0;
    let cuePedalDown = false;
    const horizon = t + this.span;
    for (let i = 0; i < this.pedals.length; i++) {
      const span = this.pedals[i]!;
      if (span.endMs < t - PAST_MS) continue;
      if (span.startMs > horizon) break;
      if (span.startMs <= t && span.endMs >= t) cuePedalDown = true;
      const sp = this.pedalBar(pCount++);
      const yBottom = H - (span.startMs - t) * ppm;
      const yTop = H - (span.endMs - t) * ppm;
      const ph = Math.max(6, yBottom - yTop);
      sp.visible = true;
      sp.y = yBottom - ph;
      sp.height = ph;
      sp.tint = pal.hit;
      sp.alpha = span.startMs <= t && span.endMs >= t ? 0.9 : 0.45;
    }
    for (let i = pCount; i < this.usedPedals; i++) this.pedalPool[i]!.visible = false;
    this.usedPedals = pCount;
    this.layers.pedalMarker.visible = this.livePedal || cuePedalDown;
    this.layers.pedalMarker.tint = this.livePedal ? pal.judge[0] : pal.hit;

    // notes: binary search for the first note that could still be on screen
    const starts = this.starts;
    let lo = 0;
    let hi = starts.length;
    const first = t - PAST_MS - this.maxDur;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid]! < first) lo = mid + 1;
      else hi = mid;
    }
    let k = 0;
    let l = 0;
    for (let i = lo; i < starts.length; i++) {
      const start = starts[i]!;
      if (start > horizon) break;
      const end = this.ends[i]!;
      if (end < t - PAST_MS) continue;
      const fx = this.fx[i]!;
      if (fx < 0) continue;

      let kind = this.fxKind[i]!;
      if (kind >= 0 && t < start - 250) kind = this.fxKind[i] = -1; // re-armed by a loop or a seek
      let alpha = this.playable[i] ? 1 : 0.5;
      let tint = this.notes[i]!.hand === 'left' ? pal.left : this.notes[i]!.hand === 'right' ? pal.right : pal.background;
      let grow = 0;
      if (kind === 3) alpha = 0.4;
      else if (kind >= 0) {
        const age = wall - this.fxAt[i]!;
        if (age < FLASH_MS) {
          tint = pal.judge[kind]!;
          grow = 2;
        } else if (age < FLASH_MS + FADE_MS) alpha = 1 - (age - FLASH_MS) / FADE_MS;
        else continue; // played and gone
      }

      const sp = this.note(k++);
      const w = this.fw[i]! * W;
      const x = fx * W + 1 - grow;
      const yBottom = H - (start - t) * ppm;
      const yTop = H - (end - t) * ppm;
      const h = Math.max(MIN_NOTE_PX, yBottom - yTop - 2) + grow * 2;
      sp.visible = true;
      sp.x = x;
      sp.y = yBottom - h - 1 + grow;
      sp.width = Math.max(2, w - 2 + grow * 2);
      sp.height = h;
      sp.tint = tint;
      sp.alpha = alpha;

      const text = this.labelText[i]!;
      if (text && w >= FINGER_MIN_WIDTH_PX && h >= 14 && kind !== 3) {
        const lb = this.label(l);
        if (this.labelShown[l] !== text) {
          lb.text = text;
          this.labelShown[l] = text;
        }
        lb.visible = true;
        lb.tint = pal.onNote;
        lb.alpha = alpha;
        lb.x = x + (w - 2) / 2;
        lb.y = yBottom - 11;
        l++;
      }
    }
    for (let i = k; i < this.usedNotes; i++) this.notePool[i]!.visible = false;
    for (let i = l; i < this.usedLabels; i++) this.labelPool[i]!.visible = false;
    this.usedNotes = k;
    this.usedLabels = l;

    // hit sparks
    for (let i = 0; i < this.sparkPool.length; i++) {
      const p = this.sparkPool[i]!;
      if (!p.sprite.visible) continue;
      const age = wall - p.born;
      if (age >= SPARK_LIFE_MS) {
        p.sprite.visible = false;
        continue;
      }
      const sec = age / 1000;
      const frac = age / SPARK_LIFE_MS;
      p.sprite.x = p.x0 + p.vx * sec;
      p.sprite.y = H - 4 + p.vy * sec + 180 * sec * sec;
      p.sprite.alpha = 1 - frac;
      p.sprite.scale.set(1 - 0.5 * frac);
    }
  };

  destroy() {
    this.destroyed = true;
    this.off?.();
    this.mo?.disconnect();
    this.mq?.removeEventListener('change', this.onTheme);
    if (this.ready) {
      this.app.ticker.remove(this.frame);
      this.app.destroy(true, { children: true });
      this.ready = false;
    }
  }
}
