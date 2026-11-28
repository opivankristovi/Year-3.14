import { describe, expect, it } from 'vitest';
import type { ChartNote, SongPart } from '../types';
import { buildChart, chartHash } from './chart';
import { foldBuiltChart, foldChart, foldPitch, playableRanges } from './fold';

let id = 0;
const note = (pitch: number, startMs: number, hand: ChartNote['hand'] = 'right', durMs = 200): ChartNote => ({
  id: id++,
  pitch,
  startMs,
  durMs,
  hand,
  finger: null,
  velocity: 80,
});

// A 49-key controller: C2 (36) to C6 (84).
const LOW = 36;
const HIGH = 84;

describe('foldPitch', () => {
  it('leaves a pitch inside the range alone, edges included', () => {
    expect(foldPitch(36, LOW, HIGH)).toBe(36);
    expect(foldPitch(84, LOW, HIGH)).toBe(84);
    expect(foldPitch(60, LOW, HIGH)).toBe(60);
  });
  it('moves by whole octaves, to the nearest spot inside', () => {
    expect(foldPitch(35, LOW, HIGH)).toBe(47);
    expect(foldPitch(85, LOW, HIGH)).toBe(73);
    expect(foldPitch(24, LOW, HIGH)).toBe(36); // exactly one octave below the low edge
    expect(foldPitch(12, LOW, HIGH)).toBe(36); // two octaves below
    expect(foldPitch(108, LOW, HIGH)).toBe(84);
    expect(foldPitch(21, LOW, HIGH)).toBe(45);
  });
  it('keeps the pitch class', () => {
    for (let p = 0; p < 128; p++) expect(foldPitch(p, LOW, HIGH) % 12).toBe(p % 12);
  });
  it('clamps when the range is narrower than an octave and has no such pitch', () => {
    expect(foldPitch(70, 60, 64)).toBe(60); // 70 -> 58, clamped to the low edge
    expect(foldPitch(75, 60, 64)).toBe(63); // 75 -> 63 fits
    expect(foldPitch(50, 60, 64)).toBe(62);
  });
});

describe('foldChart', () => {
  it('returns the same notes when everything fits', () => {
    const out = foldChart([note(40, 0), note(60, 500), note(80, 1000)], LOW, HIGH);
    expect(out.map((n) => n.pitch)).toEqual([40, 60, 80]);
    expect(out.map((n) => n.id)).toEqual([0, 1, 2]);
  });

  it('shifts notes below and above the range, both edges', () => {
    const out = foldChart([note(35, 0), note(36, 100), note(84, 200), note(85, 300), note(21, 400), note(108, 500)], LOW, HIGH);
    expect(out.map((n) => n.pitch)).toEqual([47, 36, 84, 73, 45, 84]);
  });

  it('does not change time, length, hand, finger or velocity', () => {
    const src: ChartNote = { id: 0, pitch: 20, startMs: 123, durMs: 456, hand: 'left', finger: 3, velocity: 99 };
    const [out] = foldChart([src], LOW, HIGH);
    expect(out).toMatchObject({ pitch: 44, startMs: 123, durMs: 456, hand: 'left', finger: 3, velocity: 99 });
  });

  it('does not touch its input', () => {
    const src = [note(20, 0)];
    foldChart(src, LOW, HIGH);
    expect(src[0]!.pitch).toBe(20);
  });

  it('keeps the order of notes in time and renumbers the ids', () => {
    const out = foldChart([note(100, 0), note(30, 250), note(60, 500), note(15, 750)], LOW, HIGH);
    expect(out.map((n) => n.startMs)).toEqual([0, 250, 500, 750]);
    expect(out.map((n) => n.id)).toEqual([0, 1, 2, 3]);
  });

  it('dedupes a chord whose notes land on the same pitch, keeping the longer note', () => {
    // C1, C2 and C3: C1 folds up onto C2.
    const out = foldChart([note(24, 1000, 'right', 100), note(36, 1000, 'right', 400), note(48, 1000, 'right', 200)], LOW, HIGH);
    expect(out.map((n) => n.pitch)).toEqual([36, 48]);
    expect(out[0]!.durMs).toBe(400);
  });

  it('collapses an octave pair that ends up on one pitch into a single note', () => {
    const out = foldChart([note(96, 0), note(108, 0)], LOW, HIGH);
    expect(out).toHaveLength(1);
    expect(out[0]!.pitch).toBe(84);
  });

  it('does not dedupe the same pitch at different times or in different hands', () => {
    const out = foldChart([note(24, 0, 'left'), note(36, 0, 'right'), note(24, 500, 'left'), note(36, 500, 'left')], LOW, HIGH);
    expect(out).toHaveLength(3); // the two left-hand notes at 500 collapse; the left/right pair at 0 stays
    expect(out.filter((n) => n.startMs === 0).map((n) => n.hand).sort()).toEqual(['left', 'right']);
  });

  it('folds each hand on its own: the same pitch from both hands stays two notes', () => {
    const out = foldChart([note(20, 0, 'left'), note(20, 0, 'right')], LOW, HIGH);
    expect(out.map((n) => [n.hand, n.pitch])).toEqual([
      ['left', 44],
      ['right', 44],
    ]);
  });

  it('puts the notes of one onset back in pitch order after folding', () => {
    const out = foldChart([note(30, 0), note(50, 0), note(100, 0)], LOW, HIGH);
    expect(out.map((n) => n.pitch)).toEqual([42, 50, 76]);
  });

  it('handles an empty chart', () => {
    expect(foldChart([], LOW, HIGH)).toEqual([]);
  });

  it('is idempotent', () => {
    const once = foldChart([note(10, 0), note(120, 0), note(60, 400)], LOW, HIGH);
    expect(foldChart(once, LOW, HIGH)).toEqual(once);
  });
});

const parts: SongPart[] = [
  { index: 0, name: 'Right', program: 0, defaultProgram: 0, isDrums: false, noteCount: 3, hand: 'right', colour: null, sounded: true },
  { index: 1, name: 'Left', program: 0, defaultProgram: 0, isDrums: false, noteCount: 2, hand: 'left', colour: null, sounded: true },
  { index: 2, name: 'Drums', program: 0, defaultProgram: 0, isDrums: true, noteCount: 1, hand: 'background', colour: null, sounded: true },
];
const raw = (pitch: number, startMs: number) => ({ pitch, startMs, durMs: 200, velocity: 80, finger: null });
const notesByPart = [[raw(100, 0), raw(72, 500), raw(96, 500)], [raw(28, 0), raw(40, 500)], [raw(38, 0)]];

describe('foldBuiltChart', () => {
  it('folds notes, the playable subset and the sounds together, and leaves drums where they are', () => {
    const chart = buildChart(parts, notesByPart, 'both');
    const folded = foldBuiltChart(chart, 'both', LOW, HIGH);
    expect(folded.sound).toHaveLength(folded.notes.length);
    expect(folded.notes.every((n, i) => n.id === i)).toBe(true);
    const drum = folded.notes.find((n) => folded.sound[n.id]!.drum)!;
    expect(drum.pitch).toBe(38); // a drum-map pitch is not a piano key
    for (const n of folded.playableNotes) expect(n.pitch >= LOW && n.pitch <= HIGH).toBe(true);
    expect(folded.playableNotes.every((n) => n.hand !== 'background')).toBe(true);
  });

  it('respects the hand when picking the playable notes', () => {
    const folded = foldBuiltChart(buildChart(parts, notesByPart, 'right'), 'right', LOW, HIGH);
    expect(folded.playableNotes.every((n) => n.hand === 'right')).toBe(true);
    expect(folded.playableNotes.map((n) => n.pitch)).toEqual([76, 72, 84]);
  });

  it('gives a chart that did not fit its own hash, and one that did fit keeps its hash', async () => {
    const wide = buildChart(parts, notesByPart, 'both');
    const foldedHash = await chartHash(foldBuiltChart(wide, 'both', LOW, HIGH).playableNotes, 'both');
    expect(foldedHash).not.toBe(await chartHash(wide.playableNotes, 'both'));
    const fits = buildChart(parts, [[raw(60, 0)], [raw(40, 0)], []], 'both');
    expect(await chartHash(foldBuiltChart(fits, 'both', LOW, HIGH).playableNotes, 'both')).toBe(await chartHash(fits.playableNotes, 'both'));
  });
});

describe('playableRanges', () => {
  it('reports each hand and both, ignoring drums, and null for a hand with no notes', () => {
    const r = playableRanges(buildChart(parts, notesByPart, 'both'));
    expect(r.both).toEqual({ low: 28, high: 100 });
    expect(r.right).toEqual({ low: 72, high: 100 });
    expect(r.left).toEqual({ low: 28, high: 40 });
    const only = playableRanges(buildChart([parts[0]!], [notesByPart[0]!], 'both'));
    expect(only.left).toBeNull();
  });
  it('is null for an empty song', () => {
    expect(playableRanges(buildChart(parts, [[], [], []], 'both'))).toEqual({ both: null, left: null, right: null });
  });
});
