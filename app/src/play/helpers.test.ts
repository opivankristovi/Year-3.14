import { describe, expect, it } from 'vitest';
import type { ChartNote } from '../core';
import { formatPitchLabel, keyboardRange, MIN_SPAN, MIN_SPAN_NARROW } from './helpers';

const n = (pitch: number): ChartNote => ({ id: 0, pitch, startMs: 0, durMs: 100, hand: 'right', finger: null, velocity: 80 });
const device = { from: 36, to: 84 }; // 49 keys

describe('keyboardRange zoom presets', () => {
  it('Full 88 is A0 to C8', () => {
    expect(keyboardRange('full', [n(60)], device)).toEqual({ from: 21, to: 108 });
  });

  it('My keyboard is the device range', () => {
    expect(keyboardRange('device', [n(60)], device)).toEqual({ from: 36, to: 84 });
  });

  it('Song notes is the song range plus two keys either side, snapped to white keys', () => {
    // C3 (48) to C6 (84): 46..86 -> 45 (A2) .. 86 (D6)
    const r = keyboardRange('song', [n(48), n(84)], device);
    expect(r.from).toBeLessThanOrEqual(46);
    expect(r.to).toBeGreaterThanOrEqual(86);
    expect([1, 3, 6, 8, 10]).not.toContain(r.from % 12);
    expect([1, 3, 6, 8, 10]).not.toContain(r.to % 12);
  });

  it('Song notes keeps at least two octaves for a short melody', () => {
    const r = keyboardRange('song', [n(60), n(64)], device);
    expect(r.to - r.from).toBeGreaterThanOrEqual(MIN_SPAN);
  });

  it('a narrow screen lets a short melody have wider keys: a tighter view, still holding every note', () => {
    const wide = keyboardRange('song', [n(60), n(64)], device);
    const narrow = keyboardRange('song', [n(60), n(64)], device, true);
    expect(narrow.to - narrow.from).toBeLessThan(wide.to - wide.from);
    expect(narrow.to - narrow.from).toBeGreaterThanOrEqual(MIN_SPAN_NARROW);
    expect(narrow.from).toBeLessThanOrEqual(58);
    expect(narrow.to).toBeGreaterThanOrEqual(66);
  });

  it('a narrow screen does not shrink a wide song, or change the other presets', () => {
    const notes = [n(36), n(96)];
    expect(keyboardRange('song', notes, device, true)).toEqual(keyboardRange('song', notes, device));
    expect(keyboardRange('full', notes, device, true)).toEqual({ from: 21, to: 108 });
    expect(keyboardRange('device', notes, device, true)).toEqual({ from: 36, to: 84 });
  });

  it('an empty song still gets a sensible range', () => {
    const r = keyboardRange('song', [], device);
    expect(r.from).toBeLessThan(r.to);
    expect(r.from).toBeGreaterThanOrEqual(21);
  });

  it('stays inside the 88 keys at the edges', () => {
    const r = keyboardRange('song', [n(21), n(23)], device);
    expect(r.from).toBe(21);
    const top = keyboardRange('song', [n(107), n(108)], device);
    expect(top.to).toBe(108);
  });
});

describe('formatPitchLabel', () => {
  it('formats note names, Fixed-Do, Movable-Do, Scale numbers, and Octave C markers', () => {
    expect(formatPitchLabel(60, 'note')).toBe('C4');
    expect(formatPitchLabel(60, 'solfege_fixed')).toBe('Do');
    expect(formatPitchLabel(67, 'solfege_fixed')).toBe('Sol');

    // Movable-Do and Scale numbers in G major (tonic = 7)
    expect(formatPitchLabel(67, 'solfege_movable', 7)).toBe('Do');
    expect(formatPitchLabel(71, 'solfege_movable', 7)).toBe('Mi');
    expect(formatPitchLabel(67, 'scale', 7)).toBe('1');
    expect(formatPitchLabel(74, 'scale', 7)).toBe('5');

    expect(formatPitchLabel(60, 'octave_c')).toBe('C4');
    expect(formatPitchLabel(62, 'octave_c')).toBe('');
    expect(formatPitchLabel(60, 'none')).toBe('');
  });
});
