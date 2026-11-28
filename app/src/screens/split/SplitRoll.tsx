import { useCallback, useEffect, useRef } from 'react';
import type { CustomSplit, PartNote } from '../../core';
import { pitchName, segmentAt, type Side } from '../../core';
import { cn, focusRing } from '../../components';

export interface RollView {
  startMs: number;
  visibleMs: number;
}

export interface SplitRollProps {
  notes: readonly PartNote[];
  sides: readonly Side[];
  split: CustomSplit;
  barMs: number;
  durationMs: number;
  view: RollView;
  onView: (v: RollView) => void;
  /** The marker "Split from here" uses. */
  posMs: number;
  onPos: (ms: number) => void;
  focus: number | null;
  anchor: number | null;
  onFocus: (index: number | null, extend: boolean) => void;
  /** Click or tap on a note. */
  onToggle: (index: number) => void;
  onAssign: (side: Side) => void;
  /** A drag of the split line. `end` closes the gesture so the screen can record one undo step. */
  onLine: (fromMs: number, toMs: number, pitch: number, phase: 'start' | 'move' | 'end') => void;
  onUndo: () => void;
  onRedo: () => void;
  onClearSelection: () => void;
  showGlyphs: boolean;
  /** Pitch rows the roll shows: set by the screen from the part's range. */
  lo: number;
  hi: number;
  describedBy?: string;
  /** Text for the screen-reader announcement of a focused note. */
  describe: (index: number) => string;
}

const GUTTER = 52;
const TOP = 20;
const LINE_GRAB = 5;
const BLACK = new Set([1, 3, 6, 8, 10]);
const MIN_VISIBLE_MS = 1500;

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** First index whose startMs is at least `ms` (notes are sorted by start). */
function lowerBound(notes: readonly PartNote[], ms: number): number {
  let a = 0;
  let b = notes.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (notes[m]!.startMs < ms) a = m + 1;
    else b = m;
  }
  return a;
}

/**
 * The scrolling piano roll for S06, drawn on one canvas so 20,000 notes cost no more than the few hundred in view.
 * Time runs left to right, pitch bottom to top. The amber line is the split: notes below it are left hand.
 * The wrapper is the one focusable control: arrows move between notes, so keyboard use never needs the pointer.
 */
export function SplitRoll(props: SplitRollProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  live.current = props;
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const maxDur = useRef(0);
  const drag = useRef<
    | { kind: 'pan'; x0: number; start0: number; moved: boolean }
    | { kind: 'line'; fromMs: number; toMs: number }
    | { kind: 'note'; index: number; x0: number; y0: number; shift: boolean }
    | null
  >(null);

  useEffect(() => {
    let m = 0;
    for (const n of props.notes) m = Math.max(m, n.durMs);
    maxDur.current = m;
  }, [props.notes]);

  /* ---- geometry helpers, always from the latest props */
  const geo = useCallback(() => {
    const p = live.current;
    const { w, h } = size.current;
    const plotW = Math.max(1, w - GUTTER);
    const rows = Math.max(1, p.hi - p.lo + 1);
    const rowH = (h - TOP) / rows;
    const msPerPx = p.view.visibleMs / plotW;
    return {
      w,
      h,
      plotW,
      rows,
      rowH,
      msPerPx,
      xOf: (ms: number) => GUTTER + (ms - p.view.startMs) / msPerPx,
      msOf: (x: number) => p.view.startMs + (x - GUTTER) * msPerPx,
      yTop: (pitch: number) => TOP + (p.hi - pitch) * rowH,
      lineY: (pitch: number) => TOP + (p.hi - pitch + 1) * rowH,
      pitchOfLineY: (y: number) => clamp(Math.round(p.hi + 1 - (y - TOP) / rowH), p.lo, p.hi + 1),
    };
  }, []);

  /* ---- drawing */
  const draw = useCallback(() => {
    const cv = canvas.current;
    const root = wrap.current;
    if (!cv || !root) return;
    const { w, h, dpr } = size.current;
    if (!w || !h) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const p = live.current;
    const g = geo();
    const css = getComputedStyle(root);
    const col = (name: string) => css.getPropertyValue(`--kt-color-${name}`).trim() || '#888';
    const c = {
      bg: col('highway-bg'),
      lane: col('highway-lane'),
      left: col('hand-left'),
      right: col('hand-right'),
      ink: col('on-note'),
      accent: col('accent'),
      text: col('text'),
      muted: col('text-muted'),
      border: col('border'),
    };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);

    // Pitch rows: black keys sit on a lighter lane, every C gets a rule and a label in the gutter.
    ctx.font = '11px ui-monospace, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    for (let pitch = p.lo; pitch <= p.hi; pitch++) {
      const y = g.yTop(pitch);
      if (BLACK.has(pitch % 12)) {
        ctx.fillStyle = c.lane;
        ctx.fillRect(GUTTER, y, g.plotW, g.rowH);
      }
      if (pitch % 12 === 0) {
        ctx.fillStyle = c.border;
        ctx.fillRect(GUTTER, y + g.rowH - 0.5, g.plotW, 1);
        ctx.fillStyle = c.muted;
        ctx.textAlign = 'right';
        ctx.fillText(pitchName(pitch), GUTTER - 6, y + g.rowH / 2);
      }
    }

    const endMs = p.view.startMs + p.view.visibleMs;

    // Bar lines and numbers.
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const firstBar = Math.max(0, Math.floor(p.view.startMs / p.barMs));
    const barPx = p.barMs / g.msPerPx;
    const labelEvery = barPx < 28 ? Math.ceil(28 / barPx) : 1;
    for (let b = firstBar; b * p.barMs <= endMs; b++) {
      const x = Math.round(g.xOf(b * p.barMs)) + 0.5;
      if (x < GUTTER) continue;
      ctx.fillStyle = c.border;
      ctx.fillRect(x - 0.5, TOP - 4, 1, h - TOP + 4);
      if (b % labelEvery === 0) {
        ctx.fillStyle = c.muted;
        ctx.fillText(String(b + 1), x + 4, 13);
      }
    }

    // Notes. Everything is clipped to the plot so a note cut by the left edge does not paint over the gutter.
    ctx.save();
    ctx.beginPath();
    ctx.rect(GUTTER, 0, g.plotW, h);
    ctx.clip();
    const sel = p.focus === null ? null : { a: Math.min(p.anchor ?? p.focus, p.focus), b: Math.max(p.anchor ?? p.focus, p.focus) };
    const first = lowerBound(p.notes, p.view.startMs - maxDur.current);
    const glyphs = p.showGlyphs && g.rowH >= 7;
    ctx.font = `700 ${Math.min(12, Math.floor(g.rowH - 1))}px system-ui, sans-serif`;
    for (let i = first; i < p.notes.length; i++) {
      const n = p.notes[i]!;
      if (n.startMs > endMs) break;
      const x0 = g.xOf(n.startMs);
      const x1 = g.xOf(n.startMs + n.durMs);
      if (x1 < GUTTER) continue;
      const y = g.yTop(n.pitch);
      const wpx = Math.max(3, x1 - x0 - 1);
      const side = p.sides[i];
      ctx.fillStyle = side === 'left' ? c.left : c.right;
      ctx.fillRect(x0, y + 0.5, wpx, Math.max(2, g.rowH - 1));
      if (glyphs && wpx >= 11) {
        ctx.fillStyle = c.ink;
        ctx.textBaseline = 'middle';
        ctx.fillText(side === 'left' ? 'L' : 'R', Math.max(x0, GUTTER) + 3, y + g.rowH / 2 + 0.5);
      }
      if (p.split.overrides[i] !== undefined) {
        // A note fixed by hand carries a small notch, so a line move that skips it is not a surprise.
        ctx.fillStyle = c.ink;
        ctx.fillRect(x0 + wpx - 4, y + 1.5, 3, 3);
      }
      if (sel && i >= sel.a && i <= sel.b) {
        ctx.lineWidth = i === p.focus ? 2.5 : 1.5;
        ctx.strokeStyle = i === p.focus ? c.accent : c.text;
        ctx.strokeRect(x0 - 0.5, y, wpx + 1, Math.max(3, g.rowH));
        if (i === p.focus) {
          ctx.lineWidth = 1;
          ctx.strokeStyle = c.bg;
          ctx.strokeRect(x0 - 2, y - 1.5, wpx + 4, Math.max(3, g.rowH) + 3);
        }
      }
    }

    // The split line, one segment per stretch of constant pitch.
    const segs: { from: number; to: number; pitch: number }[] = [];
    let prev = { from: 0, pitch: 60 };
    for (const l of p.split.lines) {
      segs.push({ from: prev.from, to: l.fromMs, pitch: prev.pitch });
      prev = { from: l.fromMs, pitch: l.pitch };
    }
    segs.push({ from: prev.from, to: Infinity, pitch: prev.pitch });
    ctx.strokeStyle = c.accent;
    ctx.fillStyle = c.accent;
    ctx.lineWidth = 2;
    for (const s of segs) {
      if (s.to < p.view.startMs || s.from > endMs) continue;
      const y = clamp(g.lineY(s.pitch), TOP, h - 1);
      const xa = Math.max(GUTTER, g.xOf(s.from));
      const xb = Math.min(w, Number.isFinite(s.to) ? g.xOf(s.to) : w);
      ctx.beginPath();
      ctx.moveTo(xa, y);
      ctx.lineTo(xb, y);
      ctx.stroke();
      if (s.from > 0 && xa > GUTTER) {
        ctx.fillRect(xa - 1, y - 5, 2, 10);
      }
      if (xb - xa > 60) {
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textBaseline = 'alphabetic';
        const label = `Split ${pitchName(s.pitch)}`;
        ctx.fillStyle = c.bg;
        const tw = ctx.measureText(label).width;
        ctx.fillRect(xa + 4, y - 16, tw + 8, 14);
        ctx.fillStyle = c.accent;
        ctx.fillText(label, xa + 8, y - 5);
      }
    }

    // The marker for "Split from here".
    const px = g.xOf(p.posMs);
    if (px >= GUTTER && px <= w) {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = c.text;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(px) + 0.5, TOP - 4);
      ctx.lineTo(Math.round(px) + 0.5, h);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }, [geo]);

  // Redraw whenever anything the picture depends on changes.
  useEffect(() => {
    draw();
  }, [draw, props.notes, props.sides, props.split, props.view, props.posMs, props.focus, props.anchor, props.showGlyphs, props.lo, props.hi, props.barMs]);

  // Size the backing store to the box and the device.
  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      size.current = { w, h, dpr };
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      draw();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // Colours come from the theme tokens; a theme change repaints.
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [draw]);

  /* ---- hit testing */
  const noteAt = (x: number, y: number): number => {
    const p = live.current;
    const g = geo();
    const ms = g.msOf(x);
    const pitch = p.hi - Math.floor((y - TOP) / g.rowH);
    let found = -1;
    const first = lowerBound(p.notes, ms - maxDur.current);
    for (let i = first; i < p.notes.length; i++) {
      const n = p.notes[i]!;
      if (n.startMs > ms + g.msPerPx * 2) break;
      if (n.pitch === pitch && ms >= n.startMs - g.msPerPx * 2 && ms <= n.startMs + n.durMs + g.msPerPx * 2) found = i; // later notes sit on top
    }
    return found;
  };

  const lineHit = (x: number, y: number) => {
    const p = live.current;
    const g = geo();
    const ms = g.msOf(x);
    const seg = segmentAt(p.split, ms);
    let pitch = 60;
    for (const l of p.split.lines) if (l.fromMs <= ms) pitch = l.pitch;
    const ly = clamp(g.lineY(pitch), TOP, g.h - 1);
    return Math.abs(y - ly) <= LINE_GRAB ? seg : null;
  };

  const local = (e: React.PointerEvent) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const setView = (startMs: number, visibleMs = live.current.view.visibleMs) => {
    const p = live.current;
    const vis = clamp(visibleMs, MIN_VISIBLE_MS, Math.max(MIN_VISIBLE_MS, p.durationMs));
    const start = clamp(startMs, 0, Math.max(0, p.durationMs - vis));
    p.onView({ startMs: start, visibleMs: vis });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const { x, y } = local(e);
    if (x < GUTTER) return;
    wrap.current!.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    const hit = noteAt(x, y);
    const seg = hit < 0 ? lineHit(x, y) : null;
    if (seg) {
      drag.current = { kind: 'line', fromMs: seg.fromMs, toMs: seg.toMs };
      live.current.onLine(seg.fromMs, seg.toMs, geo().pitchOfLineY(y), 'start');
    } else if (hit >= 0) {
      drag.current = { kind: 'note', index: hit, x0: x, y0: y, shift: e.shiftKey };
    } else {
      drag.current = { kind: 'pan', x0: x, start0: live.current.view.startMs, moved: false };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const { x, y } = local(e);
    if (!d) {
      if (wrap.current) wrap.current.style.cursor = x < GUTTER ? 'default' : noteAt(x, y) >= 0 ? 'pointer' : lineHit(x, y) ? 'ns-resize' : 'grab';
      return;
    }
    if (d.kind === 'line') {
      live.current.onLine(d.fromMs, d.toMs, geo().pitchOfLineY(y), 'move');
    } else if (d.kind === 'pan') {
      if (Math.abs(x - d.x0) > 4) d.moved = true;
      if (d.moved) setView(d.start0 - (x - d.x0) * geo().msPerPx);
    } else if (d.kind === 'note' && Math.hypot(x - d.x0, y - d.y0) > 8) {
      // A drag that starts on a note pans instead of assigning: touch users scroll by dragging anywhere.
      drag.current = { kind: 'pan', x0: d.x0, start0: live.current.view.startMs, moved: true };
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const { x, y } = local(e);
    if (d.kind === 'line') live.current.onLine(d.fromMs, d.toMs, geo().pitchOfLineY(y), 'end');
    else if (d.kind === 'note') {
      if (d.shift) live.current.onFocus(d.index, true);
      else {
        live.current.onFocus(d.index, false);
        live.current.onToggle(d.index);
      }
    } else if (d.kind === 'pan' && !d.moved) {
      live.current.onPos(clamp(geo().msOf(x), 0, live.current.durationMs));
      live.current.onFocus(null, false);
    }
  };

  // Wheel pans; Ctrl + wheel zooms. Needs a non-passive listener to stop the page scrolling under it.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const p = live.current;
      const g = geo();
      e.preventDefault();
      if (e.ctrlKey) {
        const factor = e.deltaY > 0 ? 1.2 : 1 / 1.2;
        const rect = el.getBoundingClientRect();
        const ms = g.msOf(e.clientX - rect.left);
        const vis = clamp(p.view.visibleMs * factor, MIN_VISIBLE_MS, Math.max(MIN_VISIBLE_MS, p.durationMs));
        const ratio = (ms - p.view.startMs) / p.view.visibleMs;
        const start = clamp(ms - ratio * vis, 0, Math.max(0, p.durationMs - vis));
        p.onView({ startMs: start, visibleMs: vis });
        return;
      }
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const start = clamp(p.view.startMs + delta * g.msPerPx, 0, Math.max(0, p.durationMs - p.view.visibleMs));
      p.onView({ startMs: start, visibleMs: p.view.visibleMs });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [geo]);

  /* ---- keyboard */
  const reveal = (index: number) => {
    const p = live.current;
    const n = p.notes[index];
    if (!n) return;
    const { startMs, visibleMs } = p.view;
    if (n.startMs < startMs + visibleMs * 0.05 || n.startMs > startMs + visibleMs * 0.9) {
      setView(n.startMs - visibleMs * 0.25);
    }
  };

  const moveFocus = (index: number, extend: boolean) => {
    const p = live.current;
    const i = clamp(index, 0, p.notes.length - 1);
    p.onFocus(i, extend);
    const n = p.notes[i];
    if (n) p.onPos(n.startMs);
    reveal(i);
  };

  /** The note at the next (dir 1) or previous (dir -1) onset, nearest in pitch to the one in focus. */
  const acrossOnsets = (from: number, dir: 1 | -1) => {
    const notes = live.current.notes;
    const cur = notes[from]!;
    let i = from;
    while (i + dir >= 0 && i + dir < notes.length && Math.abs(notes[i + dir]!.startMs - cur.startMs) <= 30) i += dir;
    const j = i + dir;
    if (j < 0 || j >= notes.length) return from;
    const t = notes[j]!.startMs;
    let k = j;
    let best = j;
    while (k >= 0 && k < notes.length && Math.abs(notes[k]!.startMs - t) <= 30) {
      if (Math.abs(notes[k]!.pitch - cur.pitch) < Math.abs(notes[best]!.pitch - cur.pitch)) best = k;
      k += dir;
    }
    return best;
  };

  const withinChord = (from: number, dir: 1 | -1) => {
    const notes = live.current.notes;
    const cur = notes[from]!;
    const j = from + dir;
    const n = notes[j];
    return n && Math.abs(n.startMs - cur.startMs) <= 30 ? j : from;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const p = live.current;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    let handled = true;
    const f = p.focus;
    if (mod && (key === 'z' || key === 'Z')) {
      if (e.shiftKey) p.onRedo();
      else p.onUndo();
    } else if (mod && (key === 'y' || key === 'Y')) p.onRedo();
    else if (mod || e.altKey) handled = false;
    else if (key === 'ArrowRight' || key === 'ArrowLeft') {
      const dir = key === 'ArrowRight' ? 1 : -1;
      if (f === null) {
        const start = lowerBound(p.notes, p.posMs);
        moveFocus(dir === 1 ? start : Math.max(0, start - 1), false);
      } else moveFocus(acrossOnsets(f, dir), e.shiftKey);
    } else if (key === 'ArrowUp' || key === 'ArrowDown') {
      if (f === null) moveFocus(lowerBound(p.notes, p.posMs), false);
      else moveFocus(withinChord(f, key === 'ArrowUp' ? 1 : -1), e.shiftKey);
    } else if (key === 'Home') moveFocus(0, e.shiftKey);
    else if (key === 'End') moveFocus(p.notes.length - 1, e.shiftKey);
    else if (key === 'PageUp') {
      // Page Up shows less (closer in), Page Down shows more.
      setView(p.view.startMs + p.view.visibleMs * 0.125, p.view.visibleMs / 1.5);
    } else if (key === 'PageDown') {
      setView(p.view.startMs - p.view.visibleMs * 0.25, p.view.visibleMs * 1.5);
    } else if (key === 'l' || key === 'L') p.onAssign('left');
    else if (key === 'r' || key === 'R') p.onAssign('right');
    else if ((key === ' ' || key === 'Enter') && f !== null) p.onToggle(f);
    else if (key === 'Escape' && f !== null) p.onClearSelection();
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <div
      ref={wrap}
      role="application"
      aria-roledescription="note roll"
      aria-label="Notes of this part"
      aria-describedby={props.describedBy}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onFocus={() => {
        const p = live.current;
        if (p.focus === null && p.notes.length && !drag.current) {
          // Landing on the roll from the keyboard puts focus on the first note in view.
          const i = Math.min(lowerBound(p.notes, p.view.startMs), p.notes.length - 1);
          p.onFocus(i, false);
          p.onPos(p.notes[i]!.startMs);
        }
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        const d = drag.current;
        drag.current = null;
        if (d?.kind === 'line') live.current.onLine(d.fromMs, d.toMs, 0, 'end');
      }}
      className={cn('relative h-120 w-full touch-none select-none overflow-hidden rounded-md border border-border bg-highway-bg', focusRing)}
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" aria-hidden="true" />
      <span className="sr-only" data-testid="roll-focus">
        {props.focus === null ? '' : props.describe(props.focus)}
      </span>
    </div>
  );
}
