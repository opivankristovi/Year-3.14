import { describe, expect, it } from 'vitest';
import {
  assignNotes,
  autoSplit,
  countSides,
  emptySplit,
  linePitchAt,
  pitchName,
  resolveSides,
  segmentAt,
  setLine,
  splitFrom,
  toggleNotes,
  type SplitNote,
} from './split';

const n = (pitch: number, startMs: number): SplitNote => ({ pitch, startMs });

describe('split line', () => {
  it('is middle C until a line says otherwise, and notes below it go left', () => {
    const notes = [n(59, 0), n(60, 100), n(72, 200)];
    expect(resolveSides(notes, null)).toEqual(['left', 'right', 'right']);
    expect(resolveSides(notes, emptySplit())).toEqual(['left', 'right', 'right']);
  });

  it('changes over time, piecewise', () => {
    const split = { lines: [{ fromMs: 1000, pitch: 67 }, { fromMs: 3000, pitch: 55 }], overrides: {} };
    expect(linePitchAt(split, 0)).toBe(60);
    expect(linePitchAt(split, 1000)).toBe(67);
    expect(linePitchAt(split, 2999)).toBe(67);
    expect(linePitchAt(split, 5000)).toBe(55);
    const notes = [n(64, 500), n(64, 1500), n(64, 3500)];
    expect(resolveSides(notes, split)).toEqual(['right', 'left', 'right']);
    expect(segmentAt(split, 1500)).toEqual({ fromMs: 1000, toMs: 3000 });
    expect(segmentAt(split, 4000)).toEqual({ fromMs: 3000, toMs: Infinity });
  });

  it('per-note overrides win over the line', () => {
    const notes = [n(40, 0), n(80, 100)];
    expect(resolveSides(notes, { lines: [], overrides: { 0: 'right', 1: 'left' } })).toEqual(['right', 'left']);
  });
});

describe('editing a split', () => {
  const notes = [n(50, 0), n(70, 500), n(50, 1000), n(70, 1500), n(50, 2000), n(70, 2500)];

  it('toggling flips one note and stores an override only when the line disagrees', () => {
    const a = toggleNotes(null, notes, [0]);
    expect(resolveSides(notes, a)[0]).toBe('right');
    expect(a.overrides).toEqual({ 0: 'right' });
    const b = toggleNotes(a, notes, [0]);
    expect(b.overrides).toEqual({});
  });

  it('toggling a selection sends everything to the side the first note is not on', () => {
    const a = toggleNotes(null, notes, [0, 1, 2]);
    expect(resolveSides(notes, a).slice(0, 3)).toEqual(['right', 'right', 'right']);
  });

  it('assigns a hand to a list of notes', () => {
    const a = assignNotes(null, notes, [1, 3], 'left');
    expect(resolveSides(notes, a)).toEqual(['left', 'left', 'left', 'left', 'left', 'right']);
  });

  it('setLine changes a stretch and restores the old line after it', () => {
    const base = { lines: [{ fromMs: 4000, pitch: 55 }], overrides: {} };
    const next = setLine(base, 1000, 72, 3000);
    expect(next.lines).toEqual([{ fromMs: 1000, pitch: 72 }, { fromMs: 3000, pitch: 60 }, { fromMs: 4000, pitch: 55 }]);
    expect(linePitchAt(next, 500)).toBe(60);
    expect(linePitchAt(next, 2000)).toBe(72);
    expect(linePitchAt(next, 3500)).toBe(60);
  });

  it('setLine drops lines that repeat the value before them', () => {
    expect(setLine(null, 0, 60).lines).toEqual([]);
    expect(setLine({ lines: [{ fromMs: 1000, pitch: 67 }], overrides: {} }, 2000, 67).lines).toEqual([{ fromMs: 1000, pitch: 67 }]);
  });

  it('split from here: new pitch for the rest of the song, later lines and later fixes go, earlier ones stay', () => {
    const base = {
      lines: [{ fromMs: 1200, pitch: 65 }, { fromMs: 2200, pitch: 52 }],
      overrides: { 0: 'right' as const, 4: 'left' as const },
    };
    const next = splitFrom(base, notes, 1000, 68);
    expect(next.lines).toEqual([{ fromMs: 1000, pitch: 68 }]);
    expect(next.overrides).toEqual({ 0: 'right' });
    expect(linePitchAt(next, 5000)).toBe(68);
    expect(linePitchAt(next, 999)).toBe(60);
  });

  it('counts the notes in each hand', () => {
    expect(countSides(notes, null)).toEqual({ left: 3, right: 3 });
    expect(countSides(notes, { lines: [{ fromMs: 0, pitch: 80 }], overrides: {} })).toEqual({ left: 6, right: 0 });
  });
});

describe('auto split', () => {
  const span = (notes: SplitNote[], sides: string[], side: string) => {
    const p = notes.filter((_, i) => sides[i] === side).map((x) => x.pitch);
    return p.length ? Math.max(...p) - Math.min(...p) : 0;
  };

  it('puts the highest notes right and the lowest left in each chord', () => {
    const notes: SplitNote[] = [];
    [0, 500, 1000, 1500].forEach((t) => {
      notes.push(n(36, t), n(43, t), n(67, t), n(76, t));
    });
    const sides = resolveSides(notes, autoSplit(notes));
    notes.forEach((x, i) => expect(sides[i]).toBe(x.pitch < 55 ? 'left' : 'right'));
  });

  it('keeps each hand within an octave and a step where the chord allows', () => {
    // C2 G2 E3 | G4 C5 E5: a six-note spread. The cut belongs in the big gap, not through a hand.
    const notes: SplitNote[] = [];
    for (let b = 0; b < 8; b++) [36, 43, 52, 67, 72, 76].forEach((p) => notes.push(n(p, b * 600)));
    const sides = resolveSides(notes, autoSplit(notes));
    expect(span(notes, sides, 'left')).toBeLessThanOrEqual(16);
    expect(span(notes, sides, 'right')).toBeLessThanOrEqual(14);
    expect(sides.filter((s) => s === 'left').length).toBe(24);
  });

  it('splits a lone two-note interval into one note per hand', () => {
    const notes = [n(48, 0), n(64, 0)];
    expect(resolveSides(notes, autoSplit(notes))).toEqual(['left', 'right']);
  });

  it('follows a melody that wanders across middle C in one hand', () => {
    // A right-hand tune dipping to A3 and B3 over a left-hand bass an octave and a half lower.
    const notes: SplitNote[] = [];
    const tune = [67, 65, 64, 62, 60, 59, 57, 59, 60, 62];
    tune.forEach((p, i) => {
      notes.push(n(36, i * 500), n(p, i * 500)); // bass and tune together as a pair
    });
    const sides = resolveSides(notes, autoSplit(notes));
    notes.forEach((x, i) => expect(sides[i]).toBe(x.pitch === 36 ? 'left' : 'right'));
  });

  it('is a pure function and handles empty and single-note parts', () => {
    expect(autoSplit([])).toEqual({ lines: [], overrides: {} });
    const one = [n(40, 0)];
    expect(resolveSides(one, autoSplit(one))).toEqual(['left']);
    const notes = [n(40, 0), n(70, 0), n(41, 500), n(72, 500)];
    expect(autoSplit(notes)).toEqual(autoSplit(notes));
  });

  it('produces one line per bar that can change between bars', () => {
    const notes: SplitNote[] = [];
    // Bar 1 (0-2000): hands split at about 60. Bar 2: both hands sit high, split near 80.
    [0, 500, 1000, 1500].forEach((t) => notes.push(n(48, t), n(64, t)));
    [2000, 2500, 3000, 3500].forEach((t) => notes.push(n(72, t), n(88, t)));
    const split = autoSplit(notes, { barMs: 2000 });
    const sides = resolveSides(notes, split);
    notes.forEach((x, i) => expect(sides[i]).toBe(x.pitch === 48 || x.pitch === 72 ? 'left' : 'right'));
    expect(Object.keys(split.overrides)).toEqual([]);
    expect(linePitchAt(split, 100)).toBeLessThanOrEqual(64);
    expect(linePitchAt(split, 100)).toBeGreaterThan(48);
    expect(linePitchAt(split, 2100)).toBeGreaterThan(72);
  });

  it('copes with 5,000 notes quickly', () => {
    const notes: SplitNote[] = [];
    for (let i = 0; i < 2500; i++) notes.push(n(40 + (i % 12), i * 100), n(64 + (i % 17), i * 100));
    const t = performance.now();
    const split = autoSplit(notes);
    expect(resolveSides(notes, split)).toHaveLength(5000);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('names', () => {
  it('uses C4 for middle C', () => {
    expect(pitchName(60)).toBe('C4');
    expect(pitchName(21)).toBe('A0');
    expect(pitchName(61)).toBe('C#4');
  });
});
