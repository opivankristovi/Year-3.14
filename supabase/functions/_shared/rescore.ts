/**
 * Server-side re-scoring of a replay log, plus the timing statistics the cheat check needs.
 *
 * `rescore` repeats `scoreReplay` from scoring.ts step for step (same Judge, same control handling) but also collects
 * the timing offset of every hit. A test (tests/rescore.test.ts) checks that its summary equals `scoreReplay`'s on random
 * logs, so the two cannot drift apart without failing the build.
 */
import { Judge, effectiveInputTime, summarize, type ReplayLog, type ScoreSummary, type ScoringNote } from './scoring.ts';

export interface Rescored {
  summary: ScoreSummary;
  /** Timing offset of every non-miss press in real-time ms (negative = early), after the latency offset. */
  offsetsMs: number[];
}

export function rescore(playable: readonly ScoringNote[], log: ReplayLog): Rescored {
  const judge = new Judge(playable, log.mode, log.speedPct);
  let speed = log.speedPct;
  let c = 0;
  const offsets: number[] = [];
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
    if (e.down) {
      const out = judge.press(e.pitch, t);
      for (const ev of out.events) {
        if (ev.type === 'judged' && ev.judgment !== 'miss' && out.kind === 'judged') offsets.push(ev.offsetMs / (speed / 100));
      }
    } else judge.release(e.pitch, t);
  });
  applyControls(Infinity);
  judge.finalize();
  return { summary: summarize(log.mode, judge.stats()), offsetsMs: offsets };
}

export interface TimingStats {
  hits: number;
  mean: number;
  /** Population standard deviation, ms. */
  sigma: number;
}

export function timingStats(offsets: readonly number[]): TimingStats {
  const n = offsets.length;
  if (!n) return { hits: 0, mean: 0, sigma: 0 };
  const mean = offsets.reduce((a, b) => a + b, 0) / n;
  const variance = offsets.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  return { hits: n, mean, sigma: Math.sqrt(variance) };
}

/** the README (Online features): timing sigma under 2 ms over 200+ hit notes is not a human. */
export const INHUMAN_MIN_HITS = 200;
export const INHUMAN_SIGMA_MS = 2;

export const looksInhuman = (s: TimingStats) => s.hits >= INHUMAN_MIN_HITS && s.sigma < INHUMAN_SIGMA_MS;
