import { describe, expect, it } from 'vitest';
import { looksInhuman, rescore, timingStats } from '../functions/_shared/rescore.ts';
import { scoreReplay, type ReplayControl, type ReplayEvent, type ReplayLog } from '../functions/_shared/scoring.ts';
import { makeNotes, prng, toScoring } from './helpers/fixtures.ts';

/** A messy but valid log: misses, wrong notes, double presses, early releases, speed changes and seeks. */
function messyLog(seed: number, mode: 'rhythm' | 'performance', speedPct: number, withControls: boolean) {
  const rnd = prng(seed);
  const notes = makeNotes(20 + Math.floor(rnd() * 60), seed);
  const events: ReplayEvent[] = [];
  for (const n of toScoring(notes)) {
    const r = rnd();
    if (r < 0.12) continue; // never played
    const off = (rnd() * 2 - 1) * 150;
    events.push({ t: Math.round((n.startMs + off) * 10) / 10, pitch: n.pitch, down: true, vel: 70 });
    if (rnd() < 0.2) events.push({ t: Math.round((n.startMs + off + 20) * 10) / 10, pitch: n.pitch, down: true, vel: 70 }); // double press
    events.push({ t: Math.round((n.startMs + off + n.durMs * (0.3 + rnd())) * 10) / 10, pitch: n.pitch, down: false, vel: 0 });
    if (rnd() < 0.1) events.push({ t: n.startMs + 5, pitch: 20 + Math.floor(rnd() * 5), down: true, vel: 60 }); // wrong note
  }
  events.sort((a, b) => a.t - b.t);
  const controls: ReplayControl[] = withControls
    ? [
        { atEvent: Math.floor(events.length / 3), kind: 'speed', pct: 80 },
        { atEvent: Math.floor(events.length / 2), kind: 'seek', toMs: 3000, sweptTo: events[Math.floor(events.length / 2)]?.t },
      ]
    : [];
  const log: ReplayLog = { chartHash: 'f'.repeat(64), mode, hand: 'both', speedPct, latencyOffsetMs: Math.floor(rnd() * 40) - 20, scoringVersion: 1, events, controls };
  return { notes: toScoring(notes), log };
}

describe('rescore', () => {
  it('gives exactly the numbers scoreReplay gives, on 60 random messy logs', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { notes, log } = messyLog(seed, seed % 2 ? 'performance' : 'rhythm', seed % 5 === 0 ? 70 : 100, seed % 3 === 0);
      expect(rescore(notes, log).summary, `seed ${seed}`).toEqual(scoreReplay({ playable: notes }, log));
    }
  });

  it('collects one timing offset per hit, in real time', () => {
    const { notes, log } = messyLog(11, 'performance', 100, false);
    const r = rescore(notes, log);
    const hits = r.summary.counts.perfect + r.summary.counts.great + r.summary.counts.good;
    expect(r.offsetsMs.length).toBe(hits);
    expect(r.offsetsMs.every((o) => Math.abs(o) <= 120)).toBe(true);
  });
});

describe('timing statistics', () => {
  it('computes mean and population standard deviation', () => {
    expect(timingStats([])).toEqual({ hits: 0, mean: 0, sigma: 0 });
    const s = timingStats([-10, 0, 10]);
    expect(s.mean).toBe(0);
    expect(s.sigma).toBeCloseTo(Math.sqrt(200 / 3), 10);
  });

  it('flags only machine-steady timing over at least 200 hits', () => {
    const steady = (n: number, wobble: number) => Array.from({ length: n }, (_, i) => (i % 2 ? wobble : -wobble));
    expect(looksInhuman(timingStats(steady(200, 0)))).toBe(true);
    expect(looksInhuman(timingStats(steady(199, 0)))).toBe(false);
    expect(looksInhuman(timingStats(steady(400, 1.9)))).toBe(true);
    expect(looksInhuman(timingStats(steady(400, 2.1)))).toBe(false);
    expect(looksInhuman(timingStats(steady(400, 20)))).toBe(false);
  });
});
