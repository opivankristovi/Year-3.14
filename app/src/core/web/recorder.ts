/**
 * Multi-track recorder (S13): up to 6 tracks with independent GM instruments, colours, hands, and mute state,
 * optional 1/8 or 1/16 note quantisation, IndexedDB auto-save / crash recovery, and SMF export into the library.
 */
import { Midi } from '@tonejs/midi';
import type { Core, RecordingDraft, RecordingNote, RecordingTrack } from '../types';
import { db } from './db';
import { importGeneratedMidi } from './library';

const DRAFT_KEY = 'recorderDraft';

const DEFAULT_COLOURS = ['hand-right', 'hand-left', 'accent', 'judge-perfect', 'xp', 'judge-great'];

export function createBlankDraft(): RecordingDraft {
  const tracks: RecordingTrack[] = Array.from({ length: 6 }, (_, i) => ({
    index: i,
    name: `Track ${i + 1}`,
    program: 0,
    colour: DEFAULT_COLOURS[i] ?? 'accent',
    hand: i % 2 === 0 ? 'right' : 'left',
    muted: false,
    notes: [],
  }));
  return {
    id: crypto.randomUUID(),
    name: 'Untitled recording',
    bpm: 110,
    beatsPerBar: 4,
    snap: 'off',
    updatedAt: Date.now(),
    tracks,
  };
}

/** Snaps note starts and durations to an 8th or 16th-note grid when `snap !== 'off'`. */
export function quantizeNotes(notes: readonly RecordingNote[], bpm: number, snap: RecordingDraft['snap']): RecordingNote[] {
  if (snap === 'off') return notes.map((n) => ({ ...n }));
  const stepMs = (60000 / Math.max(20, bpm)) / (snap === '8th' ? 2 : 4);
  return notes
    .map((n) => {
      const startMs = Math.max(0, Math.round(n.startMs / stepMs) * stepMs);
      const durMs = Math.max(stepMs * 0.5, Math.round(n.durMs / stepMs) * stepMs);
      return { ...n, startMs, durMs };
    })
    .sort((a, b) => a.startMs - b.startMs || a.pitch - b.pitch);
}

/** Encodes a RecordingDraft (all non-empty tracks, quantised) into a standard SMF (.mid) byte array. */
export function draftToMidiBytes(draft: RecordingDraft): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(draft.bpm);
  midi.name = draft.name.trim() || 'Untitled recording';
  let added = 0;
  for (const track of draft.tracks) {
    if (!track.notes.length) continue;
    const t = midi.addTrack();
    t.name = track.name.trim() || `Track ${track.index + 1}`;
    t.instrument.number = track.program;
    const qNotes = quantizeNotes(track.notes, draft.bpm, draft.snap);
    for (const n of qNotes) {
      t.addNote({
        midi: n.pitch,
        time: n.startMs / 1000,
        duration: Math.max(0.03, n.durMs / 1000),
        velocity: Math.max(0.05, Math.min(1, n.velocity / 127)),
      });
    }
    added++;
  }
  if (!added) throw new Error('Record at least one note before saving');
  return midi.toArray();
}

export const recorderApi: NonNullable<Core['recorder']> = {
  async loadDraft() {
    const raw = (await (await db()).get('settings', DRAFT_KEY)) as RecordingDraft | undefined;
    if (!raw || !Array.isArray(raw.tracks) || !raw.tracks.some((t) => t.notes.length > 0)) return null;
    return raw;
  },
  async saveDraft(draft) {
    await (await db()).put('settings', { ...draft, updatedAt: Date.now() }, DRAFT_KEY);
  },
  async clearDraft() {
    await (await db()).delete('settings', DRAFT_KEY);
  },
  exportMidiBytes: draftToMidiBytes,
  async saveSong(draft) {
    const bytes = draftToMidiBytes(draft);
    const safeName = (draft.name.trim() || 'Untitled recording').replace(/[^A-Za-z0-9 _.-]/g, '_');
    const file = new File([bytes.slice().buffer], `${safeName}.mid`, { type: 'audio/midi' });
    const res = await importGeneratedMidi(file, 'recording');
    await (await db()).delete('settings', DRAFT_KEY);
    return res;
  },
};
