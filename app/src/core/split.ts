/**
 * Hand splitting for one-track piano parts (screen S06). Pure functions, no browser APIs, so the chart builder, the
 * screen and the tests all share them.
 *
 * A split is two things: a pitch line that can change over time (notes below the line go left, the rest go right), and
 * per-note overrides for the notes the line cannot separate. Notes are addressed by their index in the part's note list,
 * which is sorted by start time and then pitch.
 */
import type { CustomSplit } from './types';

export type Side = 'left' | 'right';

export interface SplitNote {
  pitch: number;
  startMs: number;
}

/** Middle C: the line a custom part starts with. Notes below it go left. */
export const DEFAULT_SPLIT_PITCH = 60;

/** Notes closer together than this are one chord. */
export const CHORD_WINDOW_MS = 30;

/** A hand stays comfortable up to about this many semitones (an octave plus a step). */
export const COMFORT_SPAN = 14;

export const emptySplit = (): CustomSplit => ({ lines: [], overrides: {} });

const sortLines = (lines: CustomSplit['lines']) => [...lines].sort((a, b) => a.fromMs - b.fromMs);

/** The split line (a pitch) in force at a time. Before the first line it is middle C. */
export function linePitchAt(split: CustomSplit | null | undefined, ms: number): number {
  let pitch = DEFAULT_SPLIT_PITCH;
  if (!split) return pitch;
  for (const l of split.lines) {
    if (l.fromMs <= ms) pitch = l.pitch;
    else break;
  }
  return pitch;
}

/** Start time of the segment holding `ms` and the start of the next one (Infinity for the last). */
export function segmentAt(split: CustomSplit | null | undefined, ms: number): { fromMs: number; toMs: number } {
  let from = 0;
  let to = Infinity;
  for (const l of split?.lines ?? []) {
    if (l.fromMs <= ms) from = l.fromMs;
    else {
      to = l.fromMs;
      break;
    }
  }
  return { fromMs: from, toMs: to };
}

/** Which hand each note belongs to: its override when it has one, otherwise the side of the line it sits on. */
export function resolveSides(notes: readonly SplitNote[], split: CustomSplit | null | undefined): Side[] {
  const lines = split ? sortLines(split.lines) : [];
  const overrides = split?.overrides ?? {};
  const out: Side[] = new Array(notes.length);
  let li = -1;
  let line = DEFAULT_SPLIT_PITCH;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]!;
    // Notes arrive in time order, so the line pointer only moves forward; a note out of order resets it.
    if (li >= 0 && lines[li]!.fromMs > n.startMs) {
      li = -1;
      line = DEFAULT_SPLIT_PITCH;
    }
    while (li + 1 < lines.length && lines[li + 1]!.fromMs <= n.startMs) {
      li++;
      line = lines[li]!.pitch;
    }
    out[i] = overrides[i] ?? (n.pitch < line ? 'left' : 'right');
  }
  return out;
}

/** The side of one note. Same rule as resolveSides. */
export function sideOf(split: CustomSplit | null | undefined, note: SplitNote, index: number): Side {
  return split?.overrides[index] ?? (note.pitch < linePitchAt(split, note.startMs) ? 'left' : 'right');
}

const dropOverride = (o: CustomSplit['overrides'], i: number) => {
  const { [i]: _gone, ...rest } = o;
  return rest;
};

/** Gives the listed notes a side. An override is stored only when the line alone would put the note elsewhere. */
export function assignNotes(split: CustomSplit | null | undefined, notes: readonly SplitNote[], indices: readonly number[], side: Side): CustomSplit {
  const base = split ?? emptySplit();
  let overrides = base.overrides;
  for (const i of indices) {
    const n = notes[i];
    if (!n) continue;
    const byLine: Side = n.pitch < linePitchAt(base, n.startMs) ? 'left' : 'right';
    overrides = byLine === side ? dropOverride(overrides, i) : { ...overrides, [i]: side };
  }
  return { lines: base.lines, overrides };
}

/** Flips every listed note to the other hand. A mixed selection all goes to the side the first note is not on. */
export function toggleNotes(split: CustomSplit | null | undefined, notes: readonly SplitNote[], indices: readonly number[]): CustomSplit {
  const first = indices.find((i) => notes[i]);
  if (first === undefined) return split ?? emptySplit();
  const target: Side = sideOf(split, notes[first]!, first) === 'left' ? 'right' : 'left';
  return assignNotes(split, notes, indices, target);
}

/**
 * Sets the line to `pitch` from `fromMs` up to (not including) `toMs`, which defaults to the end of the song.
 * Lines inside the range go; the line that was in force after it is restored at `toMs` so later bars keep their value.
 * Overrides inside the range are kept: a note you fixed by hand stays fixed.
 */
export function setLine(split: CustomSplit | null | undefined, fromMs: number, pitch: number, toMs = Infinity): CustomSplit {
  const base = split ?? emptySplit();
  const resume = Number.isFinite(toMs) ? linePitchAt(base, toMs) : null;
  const out = base.lines.filter((l) => l.fromMs < fromMs || l.fromMs > toMs);
  out.push({ fromMs, pitch });
  if (resume !== null) out.push({ fromMs: toMs, pitch: resume });
  return { lines: mergeLines(sortLines(out)), overrides: base.overrides };
}

/** "Split from here": the line is `pitch` from `fromMs` to the end of the song. Later lines and later overrides go. */
export function splitFrom(split: CustomSplit | null | undefined, notes: readonly SplitNote[], fromMs: number, pitch: number): CustomSplit {
  const base = split ?? emptySplit();
  const overrides: CustomSplit['overrides'] = {};
  for (const [k, v] of Object.entries(base.overrides)) {
    const n = notes[Number(k)];
    if (n && n.startMs < fromMs) overrides[k] = v;
  }
  return setLine({ lines: base.lines, overrides }, fromMs, pitch);
}

/** Removes lines that repeat the value before them, and a leading middle C line (the default). */
function mergeLines(lines: CustomSplit['lines']): CustomSplit['lines'] {
  const out: CustomSplit['lines'] = [];
  let cur = DEFAULT_SPLIT_PITCH;
  for (const l of lines) {
    if (l.pitch === cur) continue;
    out.push(l);
    cur = l.pitch;
  }
  return out;
}

/** Number of notes the split puts in each hand. */
export function countSides(notes: readonly SplitNote[], split: CustomSplit | null | undefined): { left: number; right: number } {
  let left = 0;
  const sides = resolveSides(notes, split);
  for (const s of sides) if (s === 'left') left++;
  return { left, right: sides.length - left };
}

/** True when the split changes anything compared with a plain middle C line. */
export const isSplitEdited = (split: CustomSplit | null | undefined) =>
  !!split && (split.lines.length > 0 || Object.keys(split.overrides).length > 0);

/* ------------------------------------------------------------------ auto split */

interface Chord {
  start: number; // index of the first note
  end: number; // one past the last note
  startMs: number;
}

function chordsOf(notes: readonly SplitNote[]): Chord[] {
  const out: Chord[] = [];
  let i = 0;
  while (i < notes.length) {
    let j = i + 1;
    while (j < notes.length && notes[j]!.startMs - notes[i]!.startMs <= CHORD_WINDOW_MS) j++;
    out.push({ start: i, end: j, startMs: notes[i]!.startMs });
    i = j;
  }
  return out;
}

/**
 * Decides, for one chord, how many of its notes (counting from the lowest) go to the left hand.
 * Each cut is scored by: how far each hand's span runs past a comfortable reach (heavy), how far the cut sits from the
 * hand centre we have been following (light) and the size of the gap it falls in (a wider gap is a better place to cut).
 */
function cutChord(pitches: number[], pivot: number): number {
  const n = pitches.length;
  let best = 0;
  let bestCost = Infinity;
  for (let k = 0; k <= n; k++) {
    const leftSpan = k > 1 ? pitches[k - 1]! - pitches[0]! : 0;
    const rightSpan = n - k > 1 ? pitches[n - 1]! - pitches[k]! : 0;
    const centre = k === 0 ? pitches[0]! - 0.5 : k === n ? pitches[n - 1]! + 0.5 : (pitches[k - 1]! + pitches[k]!) / 2;
    const gap = k === 0 || k === n ? 0 : pitches[k]! - pitches[k - 1]!;
    let cost = 8 * (Math.max(0, leftSpan - COMFORT_SPAN) + Math.max(0, rightSpan - COMFORT_SPAN));
    cost += 0.35 * Math.abs(centre - pivot);
    cost -= 0.6 * Math.min(gap, 12);
    // A big chord in one hand is fine, but a pair split into one note each is the natural reading.
    if (n >= 2 && (k === 0 || k === n)) cost += 1.5;
    if (cost < bestCost) {
      bestCost = cost;
      best = k;
    }
  }
  return best;
}

/**
 * Suggests a split for a whole part. Chord by chord: the highest notes go right, the lowest go left, and each hand is kept
 * within about an octave where the notes allow. Single notes follow the hand centre the earlier chords set, so a melody
 * that wanders across middle C stays in one hand. The result is stored as one pitch line per bar plus overrides for the
 * few notes a line cannot separate.
 */
export function autoSplit(notes: readonly SplitNote[], opts: { barMs?: number } = {}): CustomSplit {
  const barMs = opts.barMs && opts.barMs > 0 ? opts.barMs : 2000;
  const sides: Side[] = new Array(notes.length).fill('right');
  let pivot = DEFAULT_SPLIT_PITCH;
  for (const c of chordsOf(notes)) {
    const idx: number[] = [];
    for (let i = c.start; i < c.end; i++) idx.push(i);
    idx.sort((a, b) => notes[a]!.pitch - notes[b]!.pitch);
    const pitches = idx.map((i) => notes[i]!.pitch);
    let k: number;
    if (idx.length === 1) {
      // One note: the side of the hand centre, with a little stickiness so the centre is not thrown by one far note.
      k = pitches[0]! < pivot ? 1 : 0;
    } else {
      k = cutChord(pitches, pivot);
    }
    idx.forEach((noteIndex, r) => {
      sides[noteIndex] = r < k ? 'left' : 'right';
    });
    if (idx.length > 1 && k > 0 && k < idx.length) {
      const cut = (pitches[k - 1]! + pitches[k]!) / 2;
      pivot = 0.75 * pivot + 0.25 * cut;
    } else if (idx.length === 1) {
      // Drift towards the played note, but never past the comfortable reach of the hand it was given to.
      pivot = 0.9 * pivot + 0.1 * (pitches[0]! + (k === 1 ? 5 : -5));
    }
  }
  return linesFromSides(notes, sides, barMs);
}

/** Turns note-by-note sides into one pitch line per bar (merged where equal) plus overrides for what the lines miss. */
export function linesFromSides(notes: readonly SplitNote[], sides: readonly Side[], barMs: number): CustomSplit {
  const lines: CustomSplit['lines'] = [];
  let prev = DEFAULT_SPLIT_PITCH;
  let i = 0;
  while (i < notes.length) {
    const bar = Math.floor(notes[i]!.startMs / barMs);
    let j = i;
    while (j < notes.length && Math.floor(notes[j]!.startMs / barMs) === bar) j++;
    // Best line for notes i..j: fewest notes on the wrong side; ties go to the line nearest the previous one.
    const lo = Math.min(...notes.slice(i, j).map((n) => n.pitch));
    const hi = Math.max(...notes.slice(i, j).map((n) => n.pitch));
    let bestLine = prev;
    let bestWrong = Infinity;
    for (let t = lo; t <= hi + 1; t++) {
      let wrong = 0;
      for (let k = i; k < j; k++) {
        const left = notes[k]!.pitch < t;
        if (left !== (sides[k] === 'left')) wrong++;
      }
      if (wrong < bestWrong || (wrong === bestWrong && Math.abs(t - prev) < Math.abs(bestLine - prev))) {
        bestWrong = wrong;
        bestLine = t;
      }
    }
    if (bestLine !== prev) {
      lines.push({ fromMs: bar * barMs, pitch: bestLine });
      prev = bestLine;
    }
    i = j;
  }
  const split: CustomSplit = { lines, overrides: {} };
  const byLine = resolveSides(notes, split);
  const overrides: CustomSplit['overrides'] = {};
  byLine.forEach((s, k) => {
    if (s !== sides[k]) overrides[k] = sides[k]!;
  });
  return { lines, overrides };
}

/** Pitch name with octave, middle C = C4. */
export function pitchName(pitch: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[((pitch % 12) + 12) % 12]}${Math.floor(pitch / 12) - 1}`;
}
