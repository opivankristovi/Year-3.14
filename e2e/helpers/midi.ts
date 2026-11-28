import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Midi } = require('../../app/node_modules/@tonejs/midi/dist/Midi.js') as typeof import('@tonejs/midi');

export interface SimpleNote {
  midi: number;
  timeBeats: number;
  durationBeats: number;
  velocity?: number;
}

/** Builds a short single-track MIDI playable quickly in E2E tests (default: 240 BPM, C4-D4-E4-F4). */
export function makeShortSongMidi(opts: {
  name?: string;
  bpm?: number;
  program?: number;
  notes?: SimpleNote[];
} = {}): Buffer {
  const midi = new Midi();
  const bpm = opts.bpm ?? 240;
  midi.header.setTempo(bpm);
  if (opts.name) midi.name = opts.name;
  const track = midi.addTrack();
  track.name = 'Piano';
  track.instrument.number = opts.program ?? 0;
  const secPerBeat = 60 / bpm;
  const notes = opts.notes ?? [
    { midi: 60, timeBeats: 0, durationBeats: 0.8 },
    { midi: 62, timeBeats: 1, durationBeats: 0.8 },
    { midi: 64, timeBeats: 2, durationBeats: 0.8 },
    { midi: 65, timeBeats: 3, durationBeats: 0.8 },
  ];
  for (const n of notes) {
    track.addNote({
      midi: n.midi,
      time: n.timeBeats * secPerBeat,
      duration: n.durationBeats * secPerBeat,
      velocity: n.velocity ?? 0.8,
    });
  }
  return Buffer.from(midi.toArray());
}

/** Builds a two-track piano MIDI (right melody + left bass) for S05/S04 hand tests. */
export function makeTwoHandMidi(opts: { name?: string; bpm?: number } = {}): Buffer {
  const midi = new Midi();
  const bpm = opts.bpm ?? 240;
  midi.header.setTempo(bpm);
  if (opts.name) midi.name = opts.name;
  const sec = 60 / bpm;

  const rh = midi.addTrack();
  rh.name = 'Melody';
  rh.instrument.number = 0;
  [64, 65, 67, 69].forEach((p, i) => rh.addNote({ midi: p, time: i * sec, duration: 0.8 * sec, velocity: 0.85 }));

  const lh = midi.addTrack();
  lh.name = 'Accompaniment';
  lh.instrument.number = 0;
  [48, 50, 52, 53].forEach((p, i) => lh.addNote({ midi: p, time: i * sec, duration: 0.8 * sec, velocity: 0.7 }));

  return Buffer.from(midi.toArray());
}

/** Builds a wide single-track piano MIDI spanning >24 semitones across middle C (auto-splits as 'custom') plus optional drums. */
export function makeWideSingleTrackMidi(opts: { name?: string; includeDrums?: boolean } = {}): Buffer {
  const midi = new Midi();
  midi.header.setTempo(180);
  if (opts.name) midi.name = opts.name;
  const piano = midi.addTrack();
  piano.name = 'Solo Piano';
  piano.instrument.number = 0;
  [36, 48, 60, 72, 84].forEach((p, i) => piano.addNote({ midi: p, time: i * 0.35, duration: 0.3, velocity: 0.8 }));

  if (opts.includeDrums) {
    const drums = midi.addTrack();
    drums.name = 'Drums';
    drums.channel = 9;
    [36, 38, 42, 38].forEach((p, i) => drums.addNote({ midi: p, time: i * 0.35, duration: 0.15, velocity: 0.7 }));
  }
  return Buffer.from(midi.toArray());
}

/** Builds a 16-track non-piano + drum MIDI (F04-E1). */
export function makeOrchestralMidi(name = 'Symphony Test'): Buffer {
  const midi = new Midi();
  midi.header.setTempo(160);
  midi.name = name;
  for (let i = 0; i < 16; i++) {
    const t = midi.addTrack();
    if (i === 9) {
      t.name = 'Percussion';
      t.channel = 9;
      t.addNote({ midi: 36, time: 0, duration: 0.25, velocity: 0.7 });
      continue;
    }
    t.name = `Section ${i + 1}`;
    t.instrument.number = 40 + (i % 8); // strings/brass, no GM piano 0-7
    const count = i === 0 ? 6 : 2;
    for (let k = 0; k < count; k++) {
      t.addNote({ midi: 60 + (k % 5), time: k * 0.3, duration: 0.25, velocity: 0.75 });
    }
  }
  return Buffer.from(midi.toArray());
}

/** Builds a valid MIDI header with zero note events. */
export function makeEmptyNotesMidi(): Buffer {
  const midi = new Midi();
  midi.header.setTempo(120);
  midi.addTrack();
  return Buffer.from(midi.toArray());
}
