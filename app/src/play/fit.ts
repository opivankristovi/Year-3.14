import { noteName } from '../components/Keyboard';
import type { DeviceProfile, PitchRange } from '../core';

/** The keys of a standard 88-key piano, A0 to C8. */
export const FULL_LOW = 21;
export const FULL_HIGH = 108;

/** The keyboard a song is checked against: the device profile's key bounds. */
export interface Keyboard {
  low: number;
  high: number;
}

export const keyboardOf = (p: Pick<DeviceProfile, 'lowKey' | 'highKey'>): Keyboard => ({ low: p.lowKey, high: p.highKey });

export const keyCount = (low: number, high: number) => high - low + 1;

/** True when the keyboard is anything other than the full 88 keys. Fit checks and the "Fits my keyboard" filter only matter then. */
export const isRestricted = (k: Keyboard) => k.low > FULL_LOW || k.high < FULL_HIGH;

export interface Fit {
  fits: boolean;
  /** Semitones the song reaches below / above the keyboard. */
  below: number;
  above: number;
  /** Keys the keyboard would need to add to hold the song: below + above. */
  need: number;
}

/** How a song's range sits on a keyboard. Null when the song has no notes to play. */
export function fitOf(range: PitchRange | null | undefined, k: Keyboard): Fit | null {
  if (!range) return null;
  const below = Math.max(0, k.low - range.low);
  const above = Math.max(0, range.high - k.high);
  return { fits: below + above === 0, below, above, need: below + above };
}

const keys = (n: number) => `${n} ${n === 1 ? 'key' : 'keys'}`;

/** "Fits" or "Needs 12 more keys": words, so the badge never relies on colour. */
export function fitLabel(fit: Fit): string {
  return fit.fits ? 'Fits' : `Needs ${keys(fit.need)} more`;
}

/** "C2 to G6" */
export const rangeText = (r: PitchRange) => `${noteName(r.low)} to ${noteName(r.high)}`;

/** "C2 to G6, 44 keys" */
export const rangeWithSize = (r: PitchRange) => `${rangeText(r)}, ${keys(keyCount(r.low, r.high))}`;

/** What to call the keyboard: "49 keys" when its size is a standard one, else "keys C2 to C6". */
export function keyboardName(k: Keyboard): string {
  const n = keyCount(k.low, k.high);
  return n === 88 ? '88 keys' : `${n} keys`;
}
