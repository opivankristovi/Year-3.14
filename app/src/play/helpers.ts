import { formatPitchLabel, isBlack, noteName, type KeyLabelMode } from '../components/Keyboard';
import type { ChartNote, Settings } from '../core';

export { formatPitchLabel, noteName, type KeyLabelMode };

/** "C4", "C4 + E4 + G4". Used for the Practice "Waiting for" line. */
export function formatPitches(pitches: number[]): string {
  return [...pitches].sort((a, b) => a - b).map(noteName).join(' + ');
}

/* ------------------------------------------------------------------ computer keys */

/** Two-row virtual piano: A W S E D F T G Y H U J K are C to C (semitone offsets from the base C). */
export const KEY_OFFSETS: Record<string, number> = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12 };
export const MIN_BASE = 24;
export const MAX_BASE = 96;

/** The C the computer keys start on: the octave that best covers the notes the player has to hit. */
export function defaultBase(notes: ChartNote[]): number {
  if (!notes.length) return 60;
  const pitches = notes.map((n) => n.pitch).sort((a, b) => a - b);
  const median = pitches[pitches.length >> 1]!;
  return Math.max(MIN_BASE, Math.min(MAX_BASE - 12, 12 * Math.round((median - 6) / 12)));
}

/** MIDI note to the key letter that plays it, for drawing on the keyboard. */
export function computerKeyLabels(base: number): Record<number, string> {
  const out: Record<number, string> = {};
  for (const [k, off] of Object.entries(KEY_OFFSETS)) out[base + off] = k.toUpperCase();
  return out;
}

/* ------------------------------------------------------------------ keyboard range */

export interface Range {
  from: number;
  to: number;
}

/** Semitones a view spans at least: two octaves, so a short melody does not fill the screen with huge keys. */
export const MIN_SPAN = 23;
/** Same, on a narrow screen: fewer keys, so each one is wider to hit. */
export const MIN_SPAN_NARROW = 16;

/** White-key edges, and at least `minSpan` semitones. */
export function normalise(lo: number, hi: number, minSpan = MIN_SPAN): Range {
  let from = Math.max(21, lo);
  let to = Math.min(108, hi);
  while (to - from < minSpan) {
    if (from > 21 && (from + to) % 2 === 0) from--;
    else if (to < 108) to++;
    else if (from > 21) from--;
    else break;
  }
  while (isBlack(from) && from > 21) from--;
  while (isBlack(to) && to < 108) to++;
  return { from, to };
}

/**
 * The key range of the on-screen keyboard (and the highway above it): the whole 88 keys, the song's notes plus two keys either
 * side, or the connected keyboard's range. `narrow` (a small screen) lets the song view get as tight as 16 semitones.
 */
export function keyboardRange(zoom: Settings['display']['zoom'], notes: ChartNote[], device: Range, narrow = false): Range {
  if (zoom === 'full') return { from: 21, to: 108 };
  if (zoom === 'device') return normalise(device.from, device.to);
  const minSpan = narrow ? MIN_SPAN_NARROW : MIN_SPAN;
  if (!notes.length) return normalise(48, 72, minSpan);
  let lo = 127;
  let hi = 0;
  for (const n of notes) {
    lo = Math.min(lo, n.pitch);
    hi = Math.max(hi, n.pitch);
  }
  return normalise(lo - 2, hi + 2, minSpan);
}

export const isPlayableNote = (n: ChartNote, hand: 'left' | 'right' | 'both' | 'watch') =>
  n.hand !== 'background' && (hand === 'both' || hand === n.hand);
