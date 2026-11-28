import { describe, expect, it } from 'vitest';
import type { SongPart } from '../types';
import { buildChart, type RawNote } from './chart';

const part = (over: Partial<SongPart> = {}): SongPart => ({
  index: 0,
  name: 'Solo piano',
  program: 0,
  defaultProgram: 0,
  isDrums: false,
  noteCount: 4,
  hand: 'custom',
  colour: null,
  sounded: true,
  ...over,
});
const notes: RawNote[] = [48, 64, 70, 52].map((pitch, i) => ({ pitch, startMs: i * 500, durMs: 400, velocity: 80, finger: null }));
const handsOf = (p: SongPart) => buildChart([p], [notes], 'both').notes.map((x) => x.hand);

describe('chart building with a custom split', () => {
  it('splits at middle C when the part has no saved split', () => {
    expect(handsOf(part())).toEqual(['left', 'right', 'right', 'left']);
    expect(handsOf(part({ customSplit: null }))).toEqual(['left', 'right', 'right', 'left']);
  });

  it('uses the saved line, which can change over time', () => {
    const p = part({ customSplit: { lines: [{ fromMs: 1000, pitch: 71 }], overrides: {} } });
    expect(handsOf(p)).toEqual(['left', 'right', 'left', 'left']);
  });

  it('applies per-note fixes', () => {
    const p = part({ customSplit: { lines: [], overrides: { 0: 'right', 2: 'left' } } });
    expect(handsOf(p)).toEqual(['right', 'right', 'left', 'left']);
  });

  it('makes the right notes playable for one hand', () => {
    const p = part({ customSplit: { lines: [], overrides: { 0: 'right' } } });
    expect(buildChart([p], [notes], 'left').playableNotes.map((x) => x.pitch)).toEqual([52]);
    expect(buildChart([p], [notes], 'right').playableNotes.map((x) => x.pitch)).toEqual([48, 64, 70]);
  });

  it('ignores a split on parts that are not custom, and on drums', () => {
    const split = { lines: [{ fromMs: 0, pitch: 127 }], overrides: {} };
    expect(handsOf(part({ hand: 'right', customSplit: split }))).toEqual(['right', 'right', 'right', 'right']);
    expect(handsOf(part({ isDrums: true, customSplit: split }))).toEqual(['background', 'background', 'background', 'background']);
  });
});
