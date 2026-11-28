/** Loads the note data of a song: from the catalogue (built-ins) or by re-parsing the stored MIDI blob (imports). */
import type { PedalSpan, SongPart } from '../types';
import { catalogueById, pieceDurationMs, type CatPiece } from './catalogue';
import { parseKeyTonic, type RawNote } from './chart';
import { db } from './db';
import { parseMidi } from './midiimport';

const cache = new Map<string, Promise<RawNote[][]>>();
const pedalCache = new Map<string, Promise<PedalSpan[]>>();
const tonicCache = new Map<string, Promise<number | null>>();

/** Built-in romantic/lyrical pieces that naturally use bar-level damper pedal cues. */
const PEDALLED_PIECES = new Set(['ks-furelise', 'ks-gymnopedie', 'ks-canon', 'ks-greensleeves']);

export function piecePedals(p: CatPiece): PedalSpan[] {
  if (!PEDALLED_PIECES.has(p.id)) return [];
  const barMs = p.beatsPerBar * (60000 / p.bpm);
  const total = pieceDurationMs(p);
  const spans: PedalSpan[] = [];
  for (let b = 0; b < p.bars; b++) {
    const startMs = Math.round(b * barMs + 20);
    const endMs = Math.min(total, Math.round((b + 1) * barMs - 40));
    if (endMs > startMs + 60) spans.push({ startMs, endMs });
  }
  return spans;
}

export function pieceNotes(p: CatPiece): RawNote[][] {
  const msPerBeat = 60000 / p.bpm;
  const out: RawNote[][] = [[], []]; // 0 = right hand, 1 = left hand
  for (const n of p.notes) {
    out[n.hand === 'right' ? 0 : 1]!.push({
      pitch: n.pitch,
      startMs: n.startBeat * msPerBeat,
      durMs: n.lenBeats * msPerBeat,
      velocity: n.velocity,
      finger: n.finger,
    });
  }
  for (const l of out) l.sort((a, b) => a.startMs - b.startMs || a.pitch - b.pitch);
  return out;
}

export function pieceParts(p: CatPiece): SongPart[] {
  const mk = (index: number, name: string, hand: 'left' | 'right'): SongPart => ({
    index,
    name,
    program: 0,
    defaultProgram: 0,
    isDrums: false,
    noteCount: p.notes.filter((n) => n.hand === hand).length,
    hand,
    colour: null,
    sounded: true,
  });
  return [mk(0, 'Right hand', 'right'), mk(1, 'Left hand', 'left')];
}

export function loadNotes(songId: string): Promise<RawNote[][]> {
  let p = cache.get(songId);
  if (!p) {
    p = (async () => {
      const piece = catalogueById.get(songId);
      if (piece) return pieceNotes(piece);
      const file = await (await db()).get('files', songId);
      if (!file) throw new Error('The stored file for this song is missing');
      return parseMidi(await file.blob.arrayBuffer()).notes;
    })();
    cache.set(songId, p);
    p.catch(() => cache.delete(songId));
  }
  return p;
}

export function loadPedals(songId: string): Promise<PedalSpan[]> {
  let p = pedalCache.get(songId);
  if (!p) {
    p = (async () => {
      const piece = catalogueById.get(songId);
      if (piece) return piecePedals(piece);
      const file = await (await db()).get('files', songId);
      if (!file) return [];
      return parseMidi(await file.blob.arrayBuffer()).pedals;
    })();
    pedalCache.set(songId, p);
    p.catch(() => pedalCache.delete(songId));
  }
  return p;
}

export function loadTonic(songId: string): Promise<number | null> {
  let p = tonicCache.get(songId);
  if (!p) {
    p = (async () => {
      const piece = catalogueById.get(songId);
      if (piece) return parseKeyTonic(piece.key);
      const file = await (await db()).get('files', songId);
      if (!file) return null;
      return parseMidi(await file.blob.arrayBuffer()).tonic;
    })();
    tonicCache.set(songId, p);
    p.catch(() => tonicCache.delete(songId));
  }
  return p;
}

export function invalidateNotes(songId?: string) {
  if (songId) {
    cache.delete(songId);
    pedalCache.delete(songId);
    tonicCache.delete(songId);
  } else {
    cache.clear();
    pedalCache.clear();
    tonicCache.clear();
  }
}
