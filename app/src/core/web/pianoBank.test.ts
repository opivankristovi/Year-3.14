import { describe, expect, it } from 'vitest';
import { gmSynthPreset } from './audio';
import { buildPedalSpans } from './midiimport';
import { pickPianoSample } from './pianoBank';

const ROOT_KEYS = [21, 27, 33, 39, 45, 51, 57, 63, 69, 75, 81, 87, 93, 99, 105, 108];
const LAYERS = [
  { maxVelocity: 40, refVelocity: 40 },
  { maxVelocity: 70, refVelocity: 61 },
  { maxVelocity: 100, refVelocity: 85 },
  { maxVelocity: 127, refVelocity: 109 },
];

describe('pickPianoSample', () => {
  it('picks exact root key with playbackRate 1', () => {
    const p = pickPianoSample(69, 85, ROOT_KEYS, LAYERS)!;
    expect(p.rootKey).toBe(69);
    expect(p.layer).toBe(2);
    expect(p.playbackRate).toBe(1);
  });

  it('picks nearest root key within +/- 3 semitones and computes pitch ratio', () => {
    const up = pickPianoSample(62, 90, ROOT_KEYS, LAYERS)!; // 1 below 63, 5 above 57 -> 63
    expect(up.rootKey).toBe(63);
    expect(up.playbackRate).toBeCloseTo(2 ** (-1 / 12), 5);

    const dn = pickPianoSample(65, 90, ROOT_KEYS, LAYERS)!; // 2 above 63, 4 below 69 -> 63
    expect(dn.rootKey).toBe(63);
    expect(dn.playbackRate).toBeCloseTo(2 ** (2 / 12), 5);
  });

  it('maps velocity across the four layers monotonically in gain', () => {
    const g0 = pickPianoSample(60, 20, ROOT_KEYS, LAYERS)!;
    const g1 = pickPianoSample(60, 55, ROOT_KEYS, LAYERS)!;
    const g2 = pickPianoSample(60, 85, ROOT_KEYS, LAYERS)!;
    const g3 = pickPianoSample(60, 120, ROOT_KEYS, LAYERS)!;
    expect([g0.layer, g1.layer, g2.layer, g3.layer]).toEqual([0, 1, 2, 3]);
    expect(g0.gain).toBeLessThan(g1.gain);
    expect(g1.gain).toBeLessThan(g2.gain);
    expect(g2.gain).toBeLessThan(g3.gain);
  });

  it('returns null on empty tables', () => {
    expect(pickPianoSample(60, 80, [], LAYERS)).toBeNull();
    expect(pickPianoSample(60, 80, ROOT_KEYS, [])).toBeNull();
  });
});

describe('gmSynthPreset', () => {
  it('differentiates piano, organ, strings, and bass families', () => {
    const piano = gmSynthPreset(0, 60);
    const organ = gmSynthPreset(16, 60);
    const bass = gmSynthPreset(33, 40);
    const strings = gmSynthPreset(48, 60);
    expect(strings.attack).toBeGreaterThan(piano.attack);
    expect(organ.tau).toBeGreaterThan(piano.tau);
    expect(bass.bOctave).toBe(0.5);
  });
});

describe('buildPedalSpans', () => {
  it('pairs CC64 down/up events, merges near-adjacent spans, and closes open tail at durationMs', () => {
    const spans = buildPedalSpans(
      [
        { timeMs: 100, down: true },
        { timeMs: 500, down: false },
        { timeMs: 505, down: true }, // within 15ms -> merges
        { timeMs: 900, down: false },
        { timeMs: 1200, down: true }, // open at end -> clamps to durationMs
      ],
      1800,
    );
    expect(spans).toEqual([
      { startMs: 100, endMs: 900 },
      { startMs: 1200, endMs: 1800 },
    ]);
  });
});
