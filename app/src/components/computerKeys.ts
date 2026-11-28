import { useEffect } from 'react';

/** Two rows of the computer keyboard as a piano: white keys on the home row, black keys above. C4 = A. */
const MAP: Record<string, number> = {
  a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66, g: 67, y: 68, h: 69, u: 70, j: 71, k: 72, o: 73, l: 74, p: 75, ';': 76,
};

export const computerKeyPitch = (key: string): number | undefined => MAP[key.toLowerCase()];

/** Label drawn on keys by MIDI note, for the Keyboard component's `computerKeys` prop. */
export const computerKeyLabels: Record<number, string> = Object.fromEntries(
  Object.entries(MAP).map(([k, p]) => [p, k.toUpperCase()]),
);

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/** Computer keys as notes. Ignores auto-repeat, modifier chords and typing in fields. */
export function useComputerKeys(onNote: (pitch: number, down: boolean, t: number) => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const held = new Set<string>();
    const handle = (down: boolean) => (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typing(e.target)) return;
      const pitch = computerKeyPitch(e.key);
      if (pitch === undefined) return;
      if (down) {
        if (held.has(e.key)) return;
        held.add(e.key);
      } else held.delete(e.key);
      onNote(pitch, down, e.timeStamp);
    };
    const dn = handle(true);
    const up = handle(false);
    window.addEventListener('keydown', dn);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', dn);
      window.removeEventListener('keyup', up);
    };
  }, [onNote, enabled]);
}
