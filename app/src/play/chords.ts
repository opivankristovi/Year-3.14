/**
 * Key signatures, diatonic scales, live chord identification, and Roman numeral analysis for Free Play (S12).
 */
import { noteName } from '../components/Keyboard';

export interface KeySignatureDef {
  id: string;
  label: string;
  tonic: number;
  mode: 'major' | 'minor';
  scalePcs: number[];
}

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];
const PC_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const makeKey = (id: string, label: string, tonic: number, mode: 'major' | 'minor'): KeySignatureDef => ({
  id,
  label,
  tonic,
  mode,
  scalePcs: (mode === 'major' ? MAJOR_STEPS : MINOR_STEPS).map((s) => (tonic + s) % 12),
});

export const KEY_SIGNATURES: KeySignatureDef[] = [
  makeKey('C-major', 'C major', 0, 'major'),
  makeKey('G-major', 'G major', 7, 'major'),
  makeKey('D-major', 'D major', 2, 'major'),
  makeKey('A-major', 'A major', 9, 'major'),
  makeKey('E-major', 'E major', 4, 'major'),
  makeKey('F-major', 'F major', 5, 'major'),
  makeKey('Bb-major', 'Bb major', 10, 'major'),
  makeKey('Eb-major', 'Eb major', 3, 'major'),
  makeKey('A-minor', 'A minor', 9, 'minor'),
  makeKey('E-minor', 'E minor', 4, 'minor'),
  makeKey('D-minor', 'D minor', 2, 'minor'),
  makeKey('C-minor', 'C minor', 0, 'minor'),
];

const CHORD_TEMPLATES: { intervals: number[]; suffix: string; romanQual: 'maj' | 'min' | 'dim' | 'other' }[] = [
  { intervals: [0, 4, 7, 11], suffix: 'maj7', romanQual: 'maj' },
  { intervals: [0, 4, 7, 10], suffix: '7', romanQual: 'maj' },
  { intervals: [0, 3, 7, 10], suffix: 'm7', romanQual: 'min' },
  { intervals: [0, 3, 6, 10], suffix: 'm7b5', romanQual: 'dim' },
  { intervals: [0, 4, 7], suffix: ' major', romanQual: 'maj' },
  { intervals: [0, 3, 7], suffix: ' minor', romanQual: 'min' },
  { intervals: [0, 3, 6], suffix: ' dim', romanQual: 'dim' },
  { intervals: [0, 4, 8], suffix: ' aug', romanQual: 'other' },
  { intervals: [0, 5, 7], suffix: 'sus4', romanQual: 'other' },
  { intervals: [0, 2, 7], suffix: 'sus2', romanQual: 'other' },
  { intervals: [0, 7], suffix: '5', romanQual: 'other' },
];

const ROMAN_MAJ = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
const ROMAN_MIN = ['i', 'bii', 'ii', 'biii', 'iii', 'iv', '#iv', 'v', 'bvi', 'vi', 'bvii', 'vii'];

export interface DetectedChord {
  notes: string[];
  chordName: string | null;
  roman: string | null;
}

/** Identifies the chord symbol and Roman numeral in the chosen key from the currently held MIDI pitches. */
export function detectChord(pitches: readonly number[], keyDef: KeySignatureDef = KEY_SIGNATURES[0]!): DetectedChord {
  const sorted = [...new Set(pitches)].sort((a, b) => a - b);
  const notes = sorted.map(noteName);
  if (!sorted.length) return { notes, chordName: null, roman: null };
  if (sorted.length === 1) return { notes, chordName: notes[0]!, roman: null };

  const pcs = [...new Set(sorted.map((p) => ((p % 12) + 12) % 12))];
  const bassPc = ((sorted[0]! % 12) + 12) % 12;

  // Prefer root = bassPc first, then inversions.
  const candidates = [bassPc, ...pcs.filter((p) => p !== bassPc)];
  for (const root of candidates) {
    const intervals = new Set(pcs.map((pc) => ((pc - root) % 12 + 12) % 12));
    for (const tpl of CHORD_TEMPLATES) {
      if (tpl.intervals.length === intervals.size && tpl.intervals.every((iv) => intervals.has(iv))) {
        const rootName = PC_NAMES[root]!;
        const inv = root !== bassPc ? ` / ${PC_NAMES[bassPc]}` : '';
        const deg = ((root - keyDef.tonic) % 12 + 12) % 12;
        const baseRoman = (tpl.romanQual === 'min' || tpl.romanQual === 'dim' ? ROMAN_MIN[deg] : ROMAN_MAJ[deg]) ?? '';
        const roman = `${baseRoman}${tpl.suffix === '7' ? '7' : tpl.suffix === 'maj7' ? 'maj7' : tpl.suffix === 'm7' ? '7' : tpl.romanQual === 'dim' ? '°' : ''}`;
        return { notes, chordName: `${rootName}${tpl.suffix}${inv}`, roman };
      }
    }
  }
  return { notes, chordName: notes.join(' + '), roman: null };
}
