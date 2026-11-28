/**
 * Judging and scoring, per docs/engine.md. PURE: no DOM, no clocks, no randomness, so the same input log always gives
 * the same numbers (the Rust `keystrike-score` port must match this file; bump SCORING_VERSION on any change to a number).
 *
 * The live Session and `scoreReplay` both drive the same `Judge`, which is what keeps them identical.
 */
import type { Grade, Hand, Judgment, Mode } from './types.ts';

export const SCORING_VERSION = 1;

/** Judging windows in ms of song time at 100% speed (scaled by speed so they stay the same in real time). */
export const WINDOW_MS = { perfect: 35, great: 70, good: 120 } as const;
export const WEIGHT: Record<Judgment, number> = { perfect: 300, great: 200, good: 100, miss: 0 };
/** Accuracy credit in percent points per note. */
export const CREDIT: Record<Judgment, number> = { perfect: 100, great: 80, good: 50, miss: 0 };
/** Notes whose starts are within this many ms of the first note of a chord belong to the chord. */
export const CHORD_SPAN_MS = 10;
export const COMBO_STEP = 25;
export const MAX_MULTIPLIER = 4;
/** Performance mode: notes at least this long must be held for MIN_HOLD_RATIO of their length or they score half. */
export const HOLD_MIN_DUR_MS = 400;
export const MIN_HOLD_RATIO = 0.75;
export const SHORT_HOLD_FACTOR = 0.5;
/** Early / Late label thresholds (ms of song time). Never shown for Perfect. */
export const TIMING_LABEL_MS = 15;
export const COMBO_BREAK_MIN = 10;
export const GRADE_MIN: Record<'S' | 'A' | 'B' | 'C', number> = { S: 95, A: 90, B: 80, C: 70 };

const JUDGMENTS: Judgment[] = ['perfect', 'great', 'good', 'miss'];
const UNJUDGED = -1;
const SKIPPED = 4;

export const multiplierFor = (combo: number) => Math.min(MAX_MULTIPLIER, 1 + Math.floor(combo / COMBO_STEP));
const scale = (speedPct: number) => speedPct / 100;
/** A window in song ms at the given speed. */
export const windowSongMs = (j: 'perfect' | 'great' | 'good', speedPct: number) => WINDOW_MS[j] * scale(speedPct);

/** Judgment for an absolute offset, or null when outside the Good window. Edges are inclusive. */
export function judgmentFor(absOffsetMs: number, speedPct: number): Judgment | null {
  if (absOffsetMs <= windowSongMs('perfect', speedPct)) return 'perfect';
  if (absOffsetMs <= windowSongMs('great', speedPct)) return 'great';
  if (absOffsetMs <= windowSongMs('good', speedPct)) return 'good';
  return null;
}

export function timingLabel(judgment: Judgment, offsetMs: number): 'early' | 'late' | null {
  if (judgment === 'perfect' || judgment === 'miss') return null;
  if (offsetMs < -TIMING_LABEL_MS) return 'early';
  if (offsetMs > TIMING_LABEL_MS) return 'late';
  return null;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

/** Input song time: the logged (raw) time minus the latency offset, which is wall ms so it scales with speed. */
export const effectiveInputTime = (rawT: number, latencyOffsetMs: number, speedPct: number) => rawT - latencyOffsetMs * scale(speedPct);

/* ------------------------------------------------------------------ the judge */

export interface ScoringNote {
  id: number;
  pitch: number;
  startMs: number;
  durMs: number;
}

export type JudgeEvent =
  | { type: 'judged'; noteId: number; judgment: Judgment; offsetMs: number; combo: number; multiplier: number; points: number; accuracy: number }
  | { type: 'comboBroken'; from: number }
  | { type: 'hold'; noteId: number; short: boolean; points: number };

/** `events` are the judgments this press caused (including any Miss swept just before it). `wrong` = no note matched. */
export interface PressOutcome {
  kind: 'judged' | 'wrong' | 'ignored';
  events: JudgeEvent[];
}

export interface RunStats {
  playable: number;
  counts: Record<Judgment, number>;
  wrongNotes: number;
  points: number;
  /** Sum of accuracy credit, in percent points (100 per Perfect). */
  credit: number;
  judged: number;
  combo: number;
  maxCombo: number;
}

const NONE: JudgeEvent[] = [];

export class Judge {
  private readonly notes: ScoringNote[];
  private readonly status: Int8Array;
  private readonly pts: Float64Array;
  private readonly shortHold: Uint8Array;
  private readonly chordFirst: Int32Array;
  private readonly chordLast: Int32Array;
  private readonly counts = [0, 0, 0, 0];
  private creditSum = 0;
  private judgedCount = 0;
  private pointsSum = 0;
  private wrong = 0;
  private combo = 0;
  private maxCombo = 0;
  private speed: number;
  private sweepIdx = 0;
  private firstOpen = 0;
  private held = new Map<number, { i: number; t: number }>();

  constructor(
    notes: readonly ScoringNote[],
    readonly mode: Mode,
    speedPct: number,
  ) {
    this.notes = [...notes].sort((a, b) => a.startMs - b.startMs || a.id - b.id);
    const n = this.notes.length;
    this.speed = speedPct;
    this.status = new Int8Array(n).fill(UNJUDGED);
    this.pts = new Float64Array(n);
    this.shortHold = new Uint8Array(n);
    this.chordFirst = new Int32Array(n);
    this.chordLast = new Int32Array(n);
    let f = 0;
    for (let i = 0; i < n; i++) {
      if (this.notes[i]!.startMs - this.notes[f]!.startMs > CHORD_SPAN_MS) f = i;
      this.chordFirst[i] = f;
    }
    for (let i = n - 1, last = n - 1; i >= 0; i--) {
      if (i === n - 1 || this.chordFirst[i + 1] !== this.chordFirst[i]) last = i;
      this.chordLast[i] = last;
    }
  }

  setSpeed(pct: number) {
    this.speed = pct;
  }

  get playable() {
    return this.notes.length;
  }

  /* ----------------------------------------------------------- helpers */

  private lowerBound(ms: number): number {
    let lo = 0;
    let hi = this.notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.notes[mid]!.startMs < ms) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private advanceOpen() {
    while (this.firstOpen < this.notes.length && this.status[this.firstOpen] !== UNJUDGED) this.firstOpen++;
  }

  private chordComplete(i: number): boolean {
    for (let k = this.chordFirst[i]!; k <= this.chordLast[i]!; k++) {
      const s = this.status[k]!;
      if (s === UNJUDGED || s === SKIPPED || s === 3) return false;
    }
    return true;
  }

  private runningAccuracy() {
    return this.judgedCount ? this.creditSum / this.judgedCount : 0;
  }

  private set(i: number, j: number, points: number) {
    this.status[i] = j;
    this.pts[i] = points;
    this.counts[j]!++;
    this.creditSum += CREDIT[JUDGMENTS[j]!];
    this.judgedCount++;
    this.pointsSum += points;
  }

  private clear(i: number) {
    const s = this.status[i]!;
    if (s >= 0 && s <= 3) {
      this.counts[s]!--;
      this.creditSum -= CREDIT[JUDGMENTS[s]!];
      this.judgedCount--;
      this.pointsSum -= this.pts[i]!;
    }
    this.status[i] = UNJUDGED;
    this.pts[i] = 0;
    this.shortHold[i] = 0;
  }

  private judge(i: number, judgment: Judgment, offsetMs: number, out: JudgeEvent[]) {
    const j = JUDGMENTS.indexOf(judgment);
    const practice = this.mode === 'melody';
    const mult = practice ? 1 : multiplierFor(this.combo);
    this.set(i, j, WEIGHT[judgment] * mult);
    if (!practice) {
      if (judgment === 'miss') {
        if (this.combo >= COMBO_BREAK_MIN) out.push({ type: 'comboBroken', from: this.combo });
        this.combo = 0;
      } else if (this.chordComplete(i)) {
        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      }
    }
    out.push({
      type: 'judged',
      noteId: this.notes[i]!.id,
      judgment,
      offsetMs,
      combo: this.combo,
      multiplier: mult,
      points: this.pointsSum,
      accuracy: this.runningAccuracy(),
    });
  }

  /* ----------------------------------------------------------- input */

  /** Sweep: every unjudged note whose Good window has closed before `t` becomes a Miss. Not used in Practice. */
  advance(t: number): JudgeEvent[] {
    if (this.mode === 'melody') return NONE;
    const good = windowSongMs('good', this.speed);
    let out: JudgeEvent[] = NONE;
    while (this.sweepIdx < this.notes.length && this.notes[this.sweepIdx]!.startMs + good < t) {
      const i = this.sweepIdx++;
      if (this.status[i] === UNJUDGED) {
        if (out === NONE) out = [];
        this.judge(i, 'miss', t - this.notes[i]!.startMs, out);
      }
    }
    return out;
  }

  /** A key went down at input song time `t`. Sweeps first so a miss that closed before `t` is ordered before this press. */
  press(pitch: number, t: number): PressOutcome {
    const pre = this.advance(t);
    const good = windowSongMs('good', this.speed);
    let lo: number;
    let hi: number;
    if (this.mode === 'melody') {
      this.advanceOpen();
      if (this.firstOpen >= this.notes.length) return this.noMatch(t, pre);
      lo = this.chordFirst[this.firstOpen]!;
      hi = this.chordLast[this.firstOpen]!;
    } else {
      lo = this.lowerBound(t - good);
      hi = this.notes.length - 1;
    }
    let best = -1;
    let bestD = Infinity;
    for (let i = lo; i <= hi; i++) {
      const n = this.notes[i]!;
      if (n.startMs > t + good) break;
      if (n.pitch !== pitch || this.status[i] !== UNJUDGED) continue;
      const d = Math.abs(t - n.startMs);
      if (d <= good && d < bestD) {
        best = i;
        bestD = d;
      }
    }
    if (best < 0) return this.noMatch(t, pre);
    const offset = t - this.notes[best]!.startMs;
    const out = pre === NONE ? [] : pre;
    this.judge(best, this.mode === 'melody' ? 'perfect' : (judgmentFor(Math.abs(offset), this.speed) as Judgment), offset, out);
    if (this.mode === 'performance') this.held.set(pitch, { i: best, t });
    return { kind: 'judged', events: out };
  }

  private noMatch(t: number, pre: JudgeEvent[]): PressOutcome {
    // Presses during the count-in that hit nothing are free; otherwise a wrong note (it does not break the combo).
    if (t < 0) return { kind: 'ignored', events: pre };
    this.wrong++;
    return { kind: 'wrong', events: pre };
  }

  /** A key came up at input song time `t`. Applies the Performance hold rule. */
  release(pitch: number, t: number): JudgeEvent[] {
    const h = this.held.get(pitch);
    if (!h) return NONE;
    this.held.delete(pitch);
    const n = this.notes[h.i]!;
    if (n.durMs < HOLD_MIN_DUR_MS || t - h.t >= n.durMs * MIN_HOLD_RATIO) return NONE;
    if (this.shortHold[h.i] || this.status[h.i] === UNJUDGED || this.status[h.i] === 3) return NONE;
    this.shortHold[h.i] = 1;
    const was = this.pts[h.i]!;
    const now = was * SHORT_HOLD_FACTOR;
    this.pts[h.i] = now;
    this.pointsSum += now - was;
    return [{ type: 'hold', noteId: n.id, short: true, points: this.pointsSum }];
  }

  /**
   * The transport moved to `toMs` (a seek or a loop wrap). Unjudged notes before it are skipped (not missed); judgments at
   * or after it are cleared so they can be played again. The combo carries on.
   */
  seek(toMs: number) {
    const from = this.lowerBound(toMs);
    for (let i = 0; i < from; i++) if (this.status[i] === UNJUDGED) this.status[i] = SKIPPED;
    for (let i = from; i < this.notes.length; i++) if (this.status[i] !== UNJUDGED) this.clear(i);
    this.sweepIdx = from;
    this.firstOpen = 0;
    this.held.clear();
    this.advanceOpen();
  }

  /** Practice: the earliest chord that still has unplayed notes. */
  pendingChord(): { startMs: number; pitches: number[] } | null {
    this.advanceOpen();
    if (this.firstOpen >= this.notes.length) return null;
    const f = this.chordFirst[this.firstOpen]!;
    const pitches: number[] = [];
    for (let k = f; k <= this.chordLast[f]!; k++) {
      if (this.status[k] === UNJUDGED && !pitches.includes(this.notes[k]!.pitch)) pitches.push(this.notes[k]!.pitch);
    }
    return { startMs: this.notes[f]!.startMs, pitches };
  }

  /** Called once the run is over: every note still unjudged or skipped counts as a Miss (no events). */
  finalize() {
    for (let i = 0; i < this.notes.length; i++) {
      const s = this.status[i]!;
      if (s === UNJUDGED || s === SKIPPED) this.set(i, 3, 0);
    }
  }

  stats(): RunStats {
    return {
      playable: this.notes.length,
      counts: { perfect: this.counts[0]!, great: this.counts[1]!, good: this.counts[2]!, miss: this.counts[3]! },
      wrongNotes: this.wrong,
      points: this.pointsSum,
      credit: this.creditSum,
      judged: this.judgedCount,
      combo: this.combo,
      maxCombo: this.maxCombo,
    };
  }
}

/* ------------------------------------------------------------------ score and grade */

export function gradeFor(mode: Mode, score: number, misses: number): Grade {
  if (score >= GRADE_MIN.S && (mode === 'melody' ? false : misses === 0)) return 'S';
  if (score >= GRADE_MIN.A) return 'A';
  if (score >= GRADE_MIN.B) return 'B';
  if (score >= GRADE_MIN.C) return 'C';
  return 'D';
}

export interface ScoreSummary {
  playable: number;
  score: number;
  /** Rounded to 0.1. */
  accuracy: number;
  grade: Grade;
  points: number;
  maxCombo: number;
  counts: Record<Judgment, number>;
  wrongNotes: number;
}

/** Final numbers from a finalized judge's stats. Accuracy is over all playable notes. */
export function summarize(mode: Mode, s: RunStats): ScoreSummary {
  const p = s.playable;
  const accuracy = p ? s.credit / p : 0;
  let score: number;
  if (!p) score = 0;
  else if (mode === 'melody') {
    const hit = s.counts.perfect + s.counts.great + s.counts.good;
    score = Math.round((100 * hit) / p - Math.min(20, (s.wrongNotes / p) * 40));
  } else {
    score = Math.round(accuracy - Math.min(10, (s.wrongNotes / p) * 20));
  }
  score = Math.max(0, Math.min(100, score));
  return {
    playable: p,
    score,
    accuracy: round1(accuracy),
    grade: gradeFor(mode, score, s.counts.miss),
    points: s.points,
    maxCombo: s.maxCombo,
    counts: s.counts,
    wrongNotes: s.wrongNotes,
  };
}

/* ------------------------------------------------------------------ replay */

export interface ReplayEvent {
  /** Input song time before the latency offset is subtracted, rounded to 0.1 ms. */
  t: number;
  pitch: number;
  down: boolean;
  vel: number;
}

/** Things that changed the judge between events. `atEvent` is the number of events logged before the change. */
export type ReplayControl = { atEvent: number; kind: 'speed'; pct: number } | { atEvent: number; kind: 'seek'; toMs: number; /** The time the live sweep had reached, so Misses that closed before the move are applied first. */ sweptTo?: number };

export interface ReplayLog {
  chartHash: string;
  mode: Mode;
  hand: Hand | 'watch';
  speedPct: number;
  latencyOffsetMs: number;
  scoringVersion: number;
  events: ReplayEvent[];
  controls: ReplayControl[];
}

/** Re-scores a recorded run. The live session must produce exactly these numbers for its own log. */
export function scoreReplay(chart: { playable: readonly ScoringNote[] }, log: ReplayLog): ScoreSummary {
  const judge = new Judge(chart.playable, log.mode, log.speedPct);
  let speed = log.speedPct;
  let c = 0;
  const controls = log.controls ?? [];
  const applyControls = (n: number) => {
    while (c < controls.length && controls[c]!.atEvent <= n) {
      const k = controls[c++]!;
      if (k.kind === 'speed') {
        speed = k.pct;
        judge.setSpeed(k.pct);
      } else {
        if (k.sweptTo !== undefined) judge.advance(k.sweptTo);
        judge.seek(k.toMs);
      }
    }
  };
  log.events.forEach((e, i) => {
    applyControls(i);
    const t = effectiveInputTime(e.t, log.latencyOffsetMs, speed);
    if (e.down) judge.press(e.pitch, t);
    else judge.release(e.pitch, t);
  });
  applyControls(Infinity);
  judge.finalize();
  return summarize(log.mode, judge.stats());
}
