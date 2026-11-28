import { describe, expect, it } from 'vitest';
import { fitLabel, fitOf, isRestricted, keyboardName, rangeText, rangeWithSize } from './fit';

const K49 = { low: 36, high: 84 };
const K88 = { low: 21, high: 108 };

describe('fitOf', () => {
  it('fits when the song sits inside, edges included', () => {
    expect(fitOf({ low: 36, high: 84 }, K49)).toEqual({ fits: true, below: 0, above: 0, need: 0 });
    expect(fitOf({ low: 48, high: 72 }, K49)?.fits).toBe(true);
  });
  it('counts the keys it is short on, per side and together', () => {
    expect(fitOf({ low: 33, high: 84 }, K49)).toEqual({ fits: false, below: 3, above: 0, need: 3 });
    expect(fitOf({ low: 36, high: 90 }, K49)).toEqual({ fits: false, below: 0, above: 6, need: 6 });
    expect(fitOf({ low: 24, high: 96 }, K49)).toEqual({ fits: false, below: 12, above: 12, need: 24 });
  });
  it('is null for a song with no notes', () => {
    expect(fitOf(null, K49)).toBeNull();
    expect(fitOf(undefined, K49)).toBeNull();
  });
  it('a song wider than 88 keys fits no keyboard', () => {
    expect(fitOf({ low: 12, high: 120 }, K88)).toMatchObject({ fits: false, need: 21 });
  });
});

describe('labels', () => {
  it('says it in words', () => {
    expect(fitLabel(fitOf({ low: 40, high: 80 }, K49)!)).toBe('Fits');
    expect(fitLabel(fitOf({ low: 35, high: 84 }, K49)!)).toBe('Needs 1 key more');
    expect(fitLabel(fitOf({ low: 24, high: 84 }, K49)!)).toBe('Needs 12 keys more');
  });
  it('writes ranges and keyboard sizes', () => {
    expect(rangeText({ low: 36, high: 84 })).toBe('C2 to C6');
    expect(rangeWithSize({ low: 36, high: 84 })).toBe('C2 to C6, 49 keys');
    expect(keyboardName(K49)).toBe('49 keys');
    expect(keyboardName(K88)).toBe('88 keys');
  });
  it('knows when the keyboard is not the full 88', () => {
    expect(isRestricted(K88)).toBe(false);
    expect(isRestricted(K49)).toBe(true);
    expect(isRestricted({ low: 21, high: 96 })).toBe(true);
  });
});
