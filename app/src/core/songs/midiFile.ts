/**
 * Writes a free song as a standard MIDI file (format 1): one conductor track (title, composer, licence note, tempo, time
 * signature) and two piano tracks named "Right hand" and "Left hand". Positions are written in ticks straight from beats,
 * so nothing drifts: a sixteenth is 120 ticks at 480 ticks per quarter note.
 */
import * as tonejs from '@tonejs/midi';
import { catalogue } from '../web/catalogue';
import { freeSongById, type FreeSong } from './registry';
import { STORE_ENTRIES } from './storeData';

const PPQ = 480;

/** `@tonejs/midi` is CommonJS: a bundler gives the named export, Node's ESM loader only gives `default`. */
const { Midi } = (tonejs as { Midi?: typeof tonejs.Midi; default?: { Midi: typeof tonejs.Midi } }).Midi
  ? (tonejs as { Midi: typeof tonejs.Midi })
  : (tonejs as unknown as { default: { Midi: typeof tonejs.Midi } }).default;

export interface SongNotes {
  /** [midi pitch, start beat, length in beats, velocity 1-127] */
  rh: [number, number, number, number][];
  lh: [number, number, number, number][];
}

/** The notes of a free song, from the catalogue (built-ins) or from the pack data. */
export function notesOf(song: FreeSong): SongNotes {
  const piece = catalogue.find((p) => p.id === song.id);
  if (piece) {
    const pick = (hand: 'left' | 'right') =>
      piece.notes.filter((n) => n.hand === hand).map((n): [number, number, number, number] => [n.pitch, n.startBeat, n.lenBeats, n.velocity]);
    return { rh: pick('right'), lh: pick('left') };
  }
  const entry = STORE_ENTRIES.find((e) => e.id === song.id);
  if (!entry) throw new Error(`No note data for ${song.id}`);
  return {
    rh: entry.rh.map(([p, s, d]) => [p, s, d, 88]),
    lh: entry.lh.map(([p, s, d]) => [p, s, d, 62]),
  };
}

/** [numerator, denominator] for a bar length in quarter notes: 4 -> 4/4, 3 -> 3/4, 2 -> 2/4, 1.5 -> 3/8. */
export function timeSignatureOf(beatsPerBar: number): [number, number] {
  if (Number.isInteger(beatsPerBar)) return [beatsPerBar, 4];
  if (Number.isInteger(beatsPerBar * 2)) return [beatsPerBar * 2, 8];
  throw new Error(`Cannot write a time signature for ${beatsPerBar} beats per bar`);
}

const KEY_NAMES = ['cb', 'gb', 'db', 'ab', 'eb', 'bb', 'f', 'c', 'g', 'd', 'a', 'e', 'b', 'f#', 'c#'];

/** Header text of the file: shown by most MIDI tools and read back as the title by the app. */
export const LICENCE_NOTE =
  'Arrangement by the Year-3.14 project, released under CC0 1.0 (public domain dedication). The composition is in the public domain.';

export function songToMidiBytes(song: FreeSong): Uint8Array {
  const { rh, lh } = notesOf(song);
  const midi = new Midi();
  midi.header.setTempo(song.bpm);
  midi.header.timeSignatures.push({ ticks: 0, timeSignature: timeSignatureOf(song.beatsPerBar), measures: 0 });
  // A key signature names the sharps and flats of a *major* key here; the app's reader would take a minor key's
  // relative major as its tonic, so minor pieces say their key in a text line instead.
  const [tonic, mode] = song.key.split(' ');
  if (mode === 'major' && KEY_NAMES.includes(tonic!.toLowerCase())) {
    midi.header.keySignatures.push({ ticks: 0, key: tonic!.toLowerCase(), scale: 'major' });
  }
  midi.name = song.title;
  midi.header.meta.push({ ticks: 0, type: 'text', text: `Composer: ${song.composer}${song.years === 'traditional' ? '' : ` (${song.years})`}` });
  midi.header.meta.push({ ticks: 0, type: 'text', text: `Key: ${song.key}` });
  midi.header.meta.push({ ticks: 0, type: 'copyrightNotice', text: LICENCE_NOTE });

  for (const [name, notes] of [['Right hand', rh], ['Left hand', lh]] as const) {
    const track = midi.addTrack();
    track.name = name;
    track.instrument.number = 0;
    const sorted = [...notes].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    for (const [pitch, start, len, vel] of sorted) {
      // The encoder floors velocity * 127, so ask for the middle of the velocity step to land on `vel` exactly.
      track.addNote({ midi: pitch, ticks: Math.round(start * PPQ), durationTicks: Math.round(len * PPQ), velocity: (vel + 0.5) / 127 });
    }
  }
  return midi.toArray();
}

export const midiBytesById = (id: string): Uint8Array => {
  const song = freeSongById.get(id);
  if (!song) throw new Error(`Unknown free song ${id}`);
  return songToMidiBytes(song);
};
