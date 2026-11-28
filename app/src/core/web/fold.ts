/**
 * Fit a song to a keyboard: the playable range of a chart, and "folding" (octave-shifting the notes that fall outside the
 * keyboard into it). Pure functions; the session and the library call them.
 */
import { playableFor, type BuiltChart } from './chart';
import type { ChartNote, Hand, PitchRange, SongRanges } from '../types';

/** Where a pitch lands after the fewest whole-octave shifts that bring it inside [low, high]. Clamps if the range is under an octave wide. */
export function foldPitch(pitch: number, low: number, high: number): number {
  if (pitch >= low && pitch <= high) return pitch;
  const p = pitch < low ? pitch + 12 * Math.ceil((low - pitch) / 12) : pitch - 12 * Math.ceil((pitch - high) / 12);
  return Math.max(low, Math.min(high, p));
}

/**
 * Folds a chart into [low, high]: every note outside the range moves by whole octaves to the nearest spot inside it, each
 * hand on its own. Notes keep their time order. Two notes of one hand that start together and land on the same pitch (a
 * chord that collapsed) become one note, the longer of the two. Ids are renumbered to the new order.
 */
export function foldChart(notes: ChartNote[], low: number, high: number): ChartNote[] {
  return foldIndexed(notes, low, high).notes;
}

/** foldChart, plus for each result note the index of the note it came from (so per-note data such as sounds can follow). `keep` marks notes that must not move (drums). */
export function foldIndexed(
  notes: readonly ChartNote[],
  low: number,
  high: number,
  keep: (i: number) => boolean = () => false,
): { notes: ChartNote[]; from: number[] } {
  const out: { note: ChartNote; from: number }[] = [];
  const seen = new Map<string, number>(); // hand|pitch|start -> index in `out`
  notes.forEach((n, i) => {
    const pitch = keep(i) ? n.pitch : foldPitch(n.pitch, low, high);
    const key = keep(i) ? null : `${n.hand}|${pitch}|${Math.round(n.startMs)}`;
    const at = key === null ? undefined : seen.get(key);
    if (at !== undefined) {
      const first = out[at]!.note;
      if (n.durMs > first.durMs) first.durMs = n.durMs;
      if (n.velocity > first.velocity) first.velocity = n.velocity;
      first.finger ??= n.finger;
      return;
    }
    if (key !== null) seen.set(key, out.length);
    out.push({ note: { ...n, pitch }, from: i });
  });
  // Folding can reorder pitches inside one onset; keep the chart order the rest of the app relies on (start, then pitch).
  const order = out.map((_, k) => k).sort((a, b) => out[a]!.note.startMs - out[b]!.note.startMs || out[a]!.note.pitch - out[b]!.note.pitch || a - b);
  const result = order.map((k, id) => ({ ...out[k]!.note, id }));
  return { notes: result, from: order.map((k) => out[k]!.from) };
}

/** Folds a built chart (notes, playable subset and sounds together). Drum notes are left alone. */
export function foldBuiltChart(chart: BuiltChart, hand: Hand | 'watch', low: number, high: number): BuiltChart {
  const { notes, from } = foldIndexed(chart.notes, low, high, (i) => chart.sound[i]!.drum);
  return { notes, playableNotes: notes.filter((n) => playableFor(n.hand, hand)), sound: from.map((i) => chart.sound[i]!) };
}

const rangeOf = (notes: ChartNote[]): PitchRange | null => {
  if (!notes.length) return null;
  let low = 127;
  let high = 0;
  for (const n of notes) {
    if (n.pitch < low) low = n.pitch;
    if (n.pitch > high) high = n.pitch;
  }
  return { low, high };
};

/** The pitch range the player has to hit, per hand choice, from a built chart. */
export function playableRanges(chart: BuiltChart): SongRanges {
  const playable = chart.notes.filter((n) => n.hand !== 'background');
  return {
    both: rangeOf(playable),
    left: rangeOf(playable.filter((n) => n.hand === 'left')),
    right: rangeOf(playable.filter((n) => n.hand === 'right')),
  };
}
