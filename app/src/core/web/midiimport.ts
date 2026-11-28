/** MIDI file parsing (via @tonejs/midi) and automatic hand assignment. */
import { Midi } from '@tonejs/midi';
import type { PartHand, PedalSpan, SongPart } from '../types';
import { MIDDLE_C, parseKeyTonic, type RawNote } from './chart';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_NOTES = 20_000;

export interface ParsedMidi {
  title: string | null;
  bpm: number;
  beatsPerBar: number;
  durationMs: number;
  parts: SongPart[];
  notes: RawNote[][]; // by part index
  noteCount: number;
  pedals: PedalSpan[];
  tonic: number | null;
}

/** Pairs CC64 sustain pedal events (down when value >= 0.5, up when < 0.5) into sorted, non-overlapping spans. */
export function buildPedalSpans(events: { timeMs: number; down: boolean }[], durationMs: number): PedalSpan[] {
  if (!events.length) return [];
  const sorted = [...events].sort((a, b) => a.timeMs - b.timeMs || Number(a.down) - Number(b.down));
  const raw: PedalSpan[] = [];
  let downAt: number | null = null;
  for (const e of sorted) {
    const t = Math.max(0, Math.min(durationMs, e.timeMs));
    if (e.down) {
      if (downAt === null) downAt = t;
    } else if (downAt !== null) {
      if (t > downAt + 20) raw.push({ startMs: downAt, endMs: t });
      downAt = null;
    }
  }
  if (downAt !== null && durationMs > downAt + 20) raw.push({ startMs: downAt, endMs: durationMs });
  const merged: PedalSpan[] = [];
  for (const s of raw) {
    const prev = merged[merged.length - 1];
    if (prev && s.startMs <= prev.endMs + 15) prev.endMs = Math.max(prev.endMs, s.endMs);
    else merged.push({ ...s });
  }
  return merged;
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

/** Throws a readable Error for unreadable files, empty files and files over the note cap. */
export function parseMidi(buffer: ArrayBuffer): ParsedMidi {
  let midi: Midi;
  try {
    midi = new Midi(buffer);
  } catch (e) {
    throw new Error(`Not a readable MIDI file${e instanceof Error && e.message ? ` (${e.message})` : ''}`);
  }

  const parts: SongPart[] = [];
  const notes: RawNote[][] = [];
  let total = 0;
  for (const track of midi.tracks) {
    if (!track.notes.length) continue;
    total += track.notes.length;
    if (total > MAX_NOTES) throw new Error(`Too many notes (the limit is ${MAX_NOTES.toLocaleString('en')})`);
    const isDrums = track.instrument.percussion || track.channel === 9;
    const index = parts.length;
    parts.push({
      index,
      name: track.name?.trim() || (isDrums ? 'Drums' : track.instrument.name) || `Part ${index + 1}`,
      program: track.instrument.number,
      defaultProgram: track.instrument.number,
      isDrums,
      noteCount: track.notes.length,
      hand: 'background',
      colour: null,
      sounded: true,
    });
    notes.push(
      track.notes
        .map((n) => ({
          pitch: n.midi,
          startMs: n.time * 1000,
          durMs: Math.max(20, n.duration * 1000),
          velocity: Math.max(1, Math.min(127, Math.round(n.velocity * 127))),
          finger: null,
        }))
        .sort((a, b) => a.startMs - b.startMs || a.pitch - b.pitch),
    );
  }
  if (!parts.length) throw new Error('No notes found in this file');

  assignHands(parts, notes);

  let end = 0;
  for (const list of notes) for (const n of list) end = Math.max(end, n.startMs + n.durMs);
  const durationMs = Math.ceil(end);
  const cc64: { timeMs: number; down: boolean }[] = [];
  for (const track of midi.tracks) {
    const list = track.controlChanges?.[64] ?? [];
    for (const ev of list) cc64.push({ timeMs: ev.time * 1000, down: ev.value >= 0.5 });
  }
  const ts = midi.header.timeSignatures[0]?.timeSignature;
  const beatsPerBar = ts ? (ts[0]! * 4) / ts[1]! : 4;
  const tonic = parseKeyTonic(midi.header.keySignatures[0]?.key);
  return {
    title: midi.name?.trim() || null,
    bpm: Math.round((midi.header.tempos[0]?.bpm ?? 120) * 100) / 100,
    beatsPerBar,
    durationMs,
    parts,
    notes,
    noteCount: total,
    pedals: buildPedalSpans(cc64, durationMs),
    tonic,
  };
}

/**
 * Hand rules:
 *  - drums (channel 10): background, sounded.
 *  - piano-like parts (GM programs 0-7) are the candidates; if there are none, the busiest pitched part stands in.
 *  - one candidate with a wide range (spans middle C, 24+ semitones): "custom", split at middle C into left/right.
 *    One candidate otherwise: right if its average pitch is at or above middle C, else left.
 *  - two or more candidates: the higher average pitch is right, the next is left, any others background.
 *  - everything else: background.
 */
export function assignHands(parts: SongPart[], notes: { pitch: number }[][]): void {
  const pitched = parts.filter((p) => !p.isDrums);
  let candidates = pitched.filter((p) => p.program < 8);
  if (!candidates.length && pitched.length) {
    candidates = [pitched.reduce((a, b) => (b.noteCount > a.noteCount ? b : a))];
  }
  const stat = (p: SongPart) => {
    const ps = notes[p.index]!.map((n) => n.pitch);
    return { lo: Math.min(...ps), hi: Math.max(...ps), mean: avg(ps) };
  };
  const set = (p: SongPart, h: PartHand) => {
    p.hand = h;
  };
  if (candidates.length === 1) {
    const p = candidates[0]!;
    const s = stat(p);
    if (s.lo < MIDDLE_C && s.hi >= MIDDLE_C && s.hi - s.lo >= 24) set(p, 'custom');
    else set(p, s.mean >= MIDDLE_C ? 'right' : 'left');
  } else if (candidates.length >= 2) {
    const sorted = [...candidates].sort((a, b) => stat(b).mean - stat(a).mean);
    set(sorted[0]!, 'right');
    set(sorted[1]!, 'left');
  }
}
