import { describe, expect, it } from 'vitest';
import { KEY_SIGNATURES, detectChord } from './chords';

describe('detectChord', () => {
  const cMaj = KEY_SIGNATURES[0]!;
  const gMaj = KEY_SIGNATURES[1]!;

  it('detects major, minor, dominant 7th, and inversions with Roman numerals', () => {
    expect(detectChord([60, 64, 67], cMaj)).toEqual({
      notes: ['C4', 'E4', 'G4'],
      chordName: 'C major',
      roman: 'I',
    });
    expect(detectChord([69, 72, 76], cMaj)).toEqual({
      notes: ['A4', 'C5', 'E5'],
      chordName: 'A minor',
      roman: 'vi',
    });
    expect(detectChord([62, 66, 69, 72], gMaj)).toEqual({
      notes: ['D4', 'F#4', 'A4', 'C5'],
      chordName: 'D7',
      roman: 'V7',
    });
    // First inversion C/E
    expect(detectChord([64, 67, 72], cMaj).chordName).toBe('C major / E');
  });

  it('handles empty or single note cleanly', () => {
    expect(detectChord([], cMaj)).toEqual({ notes: [], chordName: null, roman: null });
    expect(detectChord([60], cMaj)).toEqual({ notes: ['C4'], chordName: 'C4', roman: null });
  });
});
