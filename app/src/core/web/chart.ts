/**
 * Chart building: song parts + hand choice -> notes the highway draws and notes the player must hit.
 * Also the chart hash (leaderboard identity) and the difficulty estimate.
 */
import type { ChartNote, Hand, SongPart } from '../types';
import { resolveSides } from '../split';
import { sha256Hex } from './db';

/** A note as stored/parsed, at 100% speed. */
export interface RawNote {
  pitch: number;
  startMs: number;
  durMs: number;
  velocity: number;
  finger: number | null;
}

export const MIDDLE_C = 60;

/** Which hand a note belongs to once the part's setting is applied. 'custom' parts split at middle C here; a saved S06 split is applied by partHands. */
export function noteHand(part: SongPart, pitch: number): 'left' | 'right' | 'background' {
  switch (part.hand) {
    case 'left':
      return 'left';
    case 'right':
      return 'right';
    case 'custom':
      return pitch < MIDDLE_C ? 'left' : 'right';
    default:
      return 'background';
  }
}

/** Hands for every note of a part, in note order. Custom parts use their saved split (middle C until one is saved). */
export function partHands(part: SongPart, notes: readonly RawNote[]): ('left' | 'right' | 'background')[] {
  if (part.isDrums) return notes.map(() => 'background');
  if (part.hand === 'custom') return resolveSides(notes, part.customSplit);
  return notes.map((n) => noteHand(part, n.pitch));
}

export const isDrawn = (part: SongPart) => part.colour !== 'hidden';

export const playableFor = (h: 'left' | 'right' | 'background', hand: Hand | 'watch') =>
  h !== 'background' && (hand === 'both' || hand === h);

export interface BuiltChart {
  /** Every visible note (player's and background), sorted by startMs then pitch. */
  notes: ChartNote[];
  /** The subset the player must hit (same objects as in `notes`). */
  playableNotes: ChartNote[];
  /** Per note (same index as `notes`): what the audio engine needs to play it. */
  sound: { drum: boolean; program: number; sounded: boolean }[];
}

export function buildChart(parts: SongPart[], notesByPart: RawNote[][], hand: Hand | 'watch'): BuiltChart {
  const items: { note: ChartNote; sound: BuiltChart['sound'][number] }[] = [];
  for (const part of parts) {
    if (!isDrawn(part)) continue;
    const partNotes = notesByPart[part.index] ?? [];
    const hands = partHands(part, partNotes);
    for (let i = 0; i < partNotes.length; i++) {
      const n = partNotes[i]!;
      items.push({
        note: {
          id: 0,
          pitch: n.pitch,
          startMs: n.startMs,
          durMs: n.durMs,
          hand: hands[i]!,
          finger: n.finger,
          velocity: n.velocity,
        },
        sound: { drum: part.isDrums, program: part.program, sounded: part.sounded },
      });
    }
  }
  items.sort((a, b) => a.note.startMs - b.note.startMs || a.note.pitch - b.note.pitch);
  const notes = items.map((x, i) => {
    x.note.id = i;
    return x.note;
  });
  return { notes, playableNotes: notes.filter((n) => playableFor(n.hand, hand)), sound: items.map((x) => x.sound) };
}

/**
 * Chart hash v1: SHA-256 (hex) of "v1|<hand>|" followed by "pitch:startMs:durMs;" for each playable note, times rounded
 * to 1 ms, sorted by startMs then pitch. Same MIDI + same hand setup = same board. Never change the format in place:
 * bump the "v1" prefix instead (see the README (Online features), "Chart hash stability").
 */
export async function chartHash(playable: ChartNote[], hand: Hand | 'watch'): Promise<string> {
  const rows = playable
    .map((n) => ({ p: n.pitch, s: Math.round(n.startMs), d: Math.round(n.durMs) }))
    .sort((a, b) => a.s - b.s || a.p - b.p);
  return sha256Hex(`v1|${hand}|` + rows.map((r) => `${r.p}:${r.s}:${r.d};`).join(''));
}

/**
 * Difficulty 1-10 from the notes of both hands (drums and background excluded):
 *   onsets    = distinct note onsets (notes within 30 ms count once)
 *   eps       = 0.5 * (onsets per second over the whole span, span at least 5 s)
 *             + 0.5 * (onsets per second in the busiest quarter of 2-second windows)
 *   chordSize = average notes per onset
 *   difficulty = 1 + 7 * min(1, eps / 7) + 2.5 * min(1, (chordSize - 1) / 2), rounded and clamped to 1..10
 * So a slow one-note tune scores 1-3, a fast two-handed piece with chords 7-9. Null when there are no notes.
 */
export function difficultyOf(parts: SongPart[], notesByPart: RawNote[][]): number | null {
  const times: number[] = [];
  let count = 0;
  let first = Infinity;
  let last = 0;
  for (const part of parts) {
    if (part.isDrums || part.hand === 'background') continue;
    for (const n of notesByPart[part.index] ?? []) {
      times.push(n.startMs);
      count++;
      first = Math.min(first, n.startMs);
      last = Math.max(last, n.startMs + n.durMs);
    }
  }
  if (!count) return null;
  times.sort((a, b) => a - b);
  const onsets: number[] = [];
  for (const t of times) if (!onsets.length || t - onsets[onsets.length - 1]! > 30) onsets.push(t);

  const seconds = Math.max(5, (last - first) / 1000);
  const bins = new Map<number, number>();
  for (const t of onsets) bins.set(Math.floor(t / 2000), (bins.get(Math.floor(t / 2000)) ?? 0) + 1);
  const busy = [...bins.values()].sort((a, b) => b - a);
  const top = busy.slice(0, Math.max(1, Math.ceil(busy.length / 4)));
  const peak = top.reduce((a, b) => a + b, 0) / top.length / 2;
  const eps = 0.5 * (onsets.length / seconds) + 0.5 * peak;
  const chord = count / onsets.length;
  const d = 1 + 7 * Math.min(1, eps / 7) + 2.5 * Math.min(1, (chord - 1) / 2);
  return Math.max(1, Math.min(10, Math.round(d)));
}

/** Bar-line times (ms) from a constant tempo and bar length in quarter-note beats. */
export function barLines(durationMs: number, bpm: number, beatsPerBar: number): number[] {
  const bar = (60000 / bpm) * beatsPerBar;
  const out: number[] = [];
  for (let t = 0; t <= durationMs + 1; t += bar) out.push(Math.round(t));
  return out;
}

const KEY_PCS: Record<string, number> = {
  C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4,
  F: 5, 'E#': 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};

/** Parses a key string such as "C major", "A minor", or "F#" into pitch class 0..11, or null if unknown. */
export function parseKeyTonic(key: string | null | undefined): number | null {
  if (!key) return null;
  const m = /^([A-G][#b]?)\b/i.exec(key.trim());
  if (!m) return null;
  const norm = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
  return KEY_PCS[norm] ?? null;
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** Estimates the tonic pitch class (0-11, C=0) using Krumhansl-Schmuckler key-profile correlation + final bass cadence. */
export function estimateTonic(notes: readonly { pitch: number; durMs: number }[]): number {
  if (!notes.length) return 0;
  const weights = new Float64Array(12);
  let total = 0;
  for (const n of notes) {
    const w = Math.max(40, n.durMs);
    weights[((n.pitch % 12) + 12) % 12]! += w;
    total += w;
  }
  const tail = notes.slice(Math.max(0, notes.length - Math.max(2, Math.ceil(notes.length * 0.1))));
  const lowestTail = tail.reduce((m, n) => (n.pitch < m.pitch ? n : m), tail[0]!);
  const tailPc = ((lowestTail.pitch % 12) + 12) % 12;

  let bestTonic = 0;
  let bestScore = -Infinity;
  for (let t = 0; t < 12; t++) {
    let maj = 0;
    let min = 0;
    for (let i = 0; i < 12; i++) {
      const w = weights[(t + i) % 12]! / (total || 1);
      maj += w * MAJOR_PROFILE[i]!;
      min += w * MINOR_PROFILE[i]!;
    }
    const score = Math.max(maj, min) + (t === tailPc ? 0.35 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestTonic = t;
    }
  }
  return bestTonic;
}
