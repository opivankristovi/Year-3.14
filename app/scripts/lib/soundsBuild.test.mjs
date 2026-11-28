import { describe, expect, it } from 'vitest';
import { findOnset, parseSampleName, peakOf, sampleFileName, trimAndFade, trimSecondsFor } from './soundsBuild.mjs';

const table = [
  { upToKey: 39, seconds: 7 },
  { upToKey: 75, seconds: 4.5 },
  { upToKey: 127, seconds: 2 },
];

describe('soundsBuild', () => {
  it('picks the trim length by register', () => {
    expect(trimSecondsFor(21, table)).toBe(7);
    expect(trimSecondsFor(39, table)).toBe(7);
    expect(trimSecondsFor(40, table)).toBe(4.5);
    expect(trimSecondsFor(108, table)).toBe(2);
    expect(trimSecondsFor(200, table)).toBe(2);
  });

  it('finds the attack in either channel and treats silence as 0', () => {
    const a = new Float32Array(100);
    const b = new Float32Array(100);
    b[40] = 0.5;
    a[70] = 0.9;
    expect(findOnset([a, b], 0.01)).toBe(40);
    expect(findOnset([new Float32Array(10)], 0.01)).toBe(0);
  });

  it('trims the lead, keeps the length and fades to silence without touching the start', () => {
    const n = 1000;
    const ch = new Float32Array(n).fill(0);
    for (let i = 200; i < n; i++) ch[i] = 1;
    const [out] = trimAndFade([ch, ch], 100, { seconds: 5, fadeSeconds: 2, lead: 10, threshold: 0.1 });
    expect(out.length).toBe(500); // 5 s at 100 Hz
    expect(out[0]).toBe(0); // 10 samples of lead-in kept
    expect(out[10]).toBe(1); // the attack
    expect(out[out.length - 1]).toBeLessThan(0.01);
    expect(out[out.length - 201]).toBeCloseTo(1, 1); // fade starts 2 s from the end
    expect(ch[300]).toBe(1); // the source is not modified
  });

  it('never reads past the end of a short sample', () => {
    const ch = new Float32Array(50).fill(0.5);
    const [out] = trimAndFade([ch, ch], 100, { seconds: 5, fadeSeconds: 1, lead: 0, threshold: 0.1 });
    expect(out.length).toBe(50);
  });

  it('reports the peak, parses names and builds file names', () => {
    expect(peakOf([Float32Array.of(0.1, -0.7), Float32Array.of(0.3)])).toBeCloseTo(0.7);
    expect(parseSampleName('C#4v12_R')).toEqual({ note: 'C#4', layer: 12, side: 'R' });
    expect(parseSampleName('hammer_noise')).toBeNull();
    expect(sampleFileName(21, 0)).toBe('k021-l0.ogg');
    expect(sampleFileName(108, 3)).toBe('k108-l3.ogg');
  });
});
