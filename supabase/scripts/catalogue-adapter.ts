/**
 * pieceNotes / pieceParts from app/src/core/web/notes.ts, repeated here because notes.ts also imports the MIDI parser
 * (@tonejs/midi), which does not load under plain Node ESM. tests/catalogue.test.ts compares these with the app's own
 * functions note for note, so a change in the app shows up as a failing test here.
 */
import type { RawNote } from '../../app/src/core/web/chart.ts';
import type { CatPiece } from '../../app/src/core/web/catalogue.ts';
import type { SongPart } from '../../app/src/core/types.ts';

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
