import { describe, expect, it } from 'vitest';
import { pitchToStaff, rhythmicKind } from './sheet';

describe('pitchToStaff', () => {
  it('places C4 on step 0 with a middle-C ledger line', () => {
    const t = pitchToStaff(60, 'right');
    expect(t).toEqual({ step: 0, clef: 'treble', accidental: null, ledgers: [0] });
    const b = pitchToStaff(60, 'left');
    expect(b).toEqual({ step: 0, clef: 'bass', accidental: null, ledgers: [0] });
  });

  it('places treble staff notes without ledger lines and flags accidentals', () => {
    const e4 = pitchToStaff(64, 'right');
    expect(e4).toMatchObject({ step: 2, clef: 'treble', accidental: null, ledgers: [] });
    const fSharp = pitchToStaff(66, 'right', 7); // G major -> F#
    expect(fSharp.accidental).toBe('#');
    const bFlat = pitchToStaff(70, 'right', 5); // F major -> Bb
    expect(bFlat.accidental).toBe('b');
    expect(bFlat.step).toBe(6);
  });

  it('adds upper and lower ledger lines cleanly', () => {
    expect(pitchToStaff(81, 'right').ledgers).toEqual([12]); // A5
    expect(pitchToStaff(40, 'left').ledgers).toEqual([-12]); // E2
  });
});

describe('rhythmicKind', () => {
  it('classifies note durations relative to BPM', () => {
    expect(rhythmicKind(2000, 120)).toBe('whole');
    expect(rhythmicKind(1000, 120)).toBe('half');
    expect(rhythmicKind(500, 120)).toBe('quarter');
    expect(rhythmicKind(250, 120)).toBe('eighth');
  });
});
