import { describe, expect, it } from 'vitest';
import { parseMidi } from './midiimport';
import { createBlankDraft, draftToMidiBytes, quantizeNotes } from './recorder';

describe('recorder helpers', () => {
  it('quantizes note starts and durations to 8th and 16th grids', () => {
    const raw = [{ pitch: 60, startMs: 242, durMs: 495, velocity: 90 }];
    // At 120 BPM, 1 beat = 500 ms, 8th = 250 ms, 16th = 125 ms
    expect(quantizeNotes(raw, 120, '8th')[0]).toMatchObject({ startMs: 250, durMs: 500 });
    expect(quantizeNotes(raw, 120, '16th')[0]).toMatchObject({ startMs: 250, durMs: 500 });
    expect(quantizeNotes(raw, 120, 'off')[0]).toMatchObject({ startMs: 242, durMs: 495 });
  });

  it('exports up to 6 tracks with GM programs to valid SMF bytes', () => {
    const d = createBlankDraft();
    d.name = 'Six Track Sketch';
    d.bpm = 120;
    d.tracks[0]!.program = 0;
    d.tracks[0]!.notes.push({ pitch: 64, startMs: 0, durMs: 500, velocity: 92 });
    d.tracks[2]!.program = 48; // strings ensemble
    d.tracks[2]!.notes.push({ pitch: 48, startMs: 0, durMs: 1000, velocity: 75 });
    const bytes = draftToMidiBytes(d);
    const parsed = parseMidi(bytes.slice().buffer);
    expect(parsed.title).toBe('Six Track Sketch');
    expect(parsed.parts).toHaveLength(2);
    expect(parsed.parts[0]!.program).toBe(0);
    expect(parsed.parts[1]!.program).toBe(48);
  });

  it('rejects empty recordings on export', () => {
    const d = createBlankDraft();
    expect(() => draftToMidiBytes(d)).toThrow(/record at least one note/i);
  });
});
