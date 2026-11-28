/**
 * Pure grand-staff sheet-music layout helpers for S08 (SheetMusic.tsx).
 * Diatonic steps are measured relative to Middle C (C4 = step 0; D4 = 1; B3 = -1).
 * Treble staff lines sit at steps +2, +4, +6, +8, +10 (E4..F5).
 * Bass staff lines sit at steps -10, -8, -6, -4, -2 (G2..A3).
 */
import type { ChartNote } from '../core';

const STEP_FROM_PC_SHARP: [number, '#' | null][] = [
  [0, null], // C
  [0, '#'],  // C#
  [1, null], // D
  [1, '#'],  // D#
  [2, null], // E
  [3, null], // F
  [3, '#'],  // F#
  [4, null], // G
  [4, '#'],  // G#
  [5, null], // A
  [5, '#'],  // A#
  [6, null], // B
];

const STEP_FROM_PC_FLAT: [number, 'b' | null][] = [
  [0, null], // C
  [1, 'b'],  // Db
  [1, null], // D
  [2, 'b'],  // Eb
  [2, null], // E
  [3, null], // F
  [4, 'b'],  // Gb
  [4, null], // G
  [5, 'b'],  // Ab
  [5, null], // A
  [6, 'b'],  // Bb
  [6, null], // B
];

const FLAT_TONICS = new Set([5, 10, 3, 8, 1]); // F, Bb, Eb, Ab, Db

export interface StaffPosition {
  /** Diatonic step relative to C4 = 0. */
  step: number;
  clef: 'treble' | 'bass';
  accidental: '#' | 'b' | null;
  /** Ledger line steps to draw for this notehead. */
  ledgers: number[];
}

export function pitchToStaff(midi: number, hand?: ChartNote['hand'], tonic = 0): StaffPosition {
  const oct = Math.floor(midi / 12) - 1;
  const pc = ((midi % 12) + 12) % 12;
  const [diatonic, accidental] = (FLAT_TONICS.has(tonic) ? STEP_FROM_PC_FLAT : STEP_FROM_PC_SHARP)[pc]!;
  const step = (oct - 4) * 7 + diatonic;
  const clef: 'treble' | 'bass' = hand === 'left' && step <= 2 ? 'bass' : hand === 'right' && step >= -2 ? 'treble' : step >= 0 ? 'treble' : 'bass';

  const ledgers: number[] = [];
  if (clef === 'treble') {
    for (let s = 0; s >= step; s -= 2) ledgers.push(s);
    for (let s = 12; s <= step; s += 2) ledgers.push(s);
  } else {
    for (let s = 0; s <= step; s += 2) ledgers.push(s);
    for (let s = -12; s >= step; s -= 2) ledgers.push(s);
  }
  return { step, clef, accidental, ledgers };
}

export type NoteHeadKind = 'whole' | 'half' | 'quarter' | 'eighth';

export function rhythmicKind(durMs: number, bpm: number): NoteHeadKind {
  const beats = durMs / (60000 / Math.max(20, bpm));
  if (beats >= 3.2) return 'whole';
  if (beats >= 1.6) return 'half';
  if (beats >= 0.75) return 'quarter';
  return 'eighth';
}
