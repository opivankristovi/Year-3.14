import { useRef } from 'react';
import { cn, type Hand } from './ui';

export type KeyState = 'idle' | 'target' | 'pressed' | 'correct' | 'wrong';

export interface KeyMark {
  state: KeyState;
  /** Hand colour for target dot and pressed tint. */
  hand?: Hand;
}

const BLACK_PCS = [1, 3, 6, 8, 10];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SOLFEGE = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const SCALE_DEGREES = ['1', '#1', '2', '#2', '3', '4', '#4', '5', '#5', '6', '#6', '7'];

export type KeyLabelMode = 'none' | 'note' | 'solfege' | 'solfege_fixed' | 'solfege_movable' | 'scale' | 'octave_c';

export const isBlack = (midi: number) => BLACK_PCS.includes(midi % 12);
export const noteName = (midi: number) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

/** Formats a MIDI pitch into a short label for keys or falling notes. */
export function formatPitchLabel(midi: number, mode: KeyLabelMode, tonic = 0): string {
  const pc = ((midi % 12) + 12) % 12;
  switch (mode) {
    case 'note':
      return noteName(midi);
    case 'solfege':
    case 'solfege_fixed':
      return SOLFEGE[pc]!;
    case 'solfege_movable':
      return SOLFEGE[((pc - tonic) % 12 + 12) % 12]!;
    case 'scale':
      return SCALE_DEGREES[((pc - tonic) % 12 + 12) % 12]!;
    case 'octave_c':
      return pc === 0 ? noteName(midi) : '';
    default:
      return '';
  }
}

export interface KeyGeom {
  midi: number;
  black: boolean;
  /** Left edge and width as percentages of the keyboard width. */
  left: number;
  width: number;
}

/** Shared by Keyboard and NoteHighwayPreview so notes line up with keys. */
export function keyGeometry(from: number, to: number): { keys: KeyGeom[]; whiteWidth: number; whites: number[] } {
  const start = isBlack(from) ? from + 1 : from;
  const end = isBlack(to) ? to - 1 : to;
  const whites: number[] = [];
  for (let m = start; m <= end; m++) if (!isBlack(m)) whites.push(m);
  const w = 100 / whites.length;
  const bw = w * 0.6;
  const keys: KeyGeom[] = [];
  whites.forEach((m, i) => keys.push({ midi: m, black: false, left: i * w, width: w }));
  for (let m = start; m <= end; m++) {
    if (!isBlack(m)) continue;
    const prev = whites.indexOf(m - 1);
    if (prev < 0) continue;
    keys.push({ midi: m, black: true, left: (prev + 1) * w - bw / 2, width: bw });
  }
  return { keys, whiteWidth: w, whites };
}

export interface KeyboardProps {
  /** MIDI note numbers, inclusive. Default C3 to C5. */
  from?: number;
  to?: number;
  /** Per-key state by MIDI note. Missing keys are idle. */
  states?: Record<number, KeyMark>;
  labels?: KeyLabelMode;
  /** Tonic pitch class (0-11, C=0) for Movable-Do and Scale degree labels. */
  tonic?: number;
  /** Optional computer-key mapping drawn on keys, by MIDI note. */
  computerKeys?: Record<number, string>;
  /** Pixel height of the white keys. */
  height?: number;
  /** Mouse or touch press = note on / off. */
  onNote?: (midi: number, down: boolean) => void;
}

const tint: Record<Hand | 'none', { white: string; black: string }> = {
  left: {
    white: 'bg-[color-mix(in_oklab,var(--kt-color-hand-left)_30%,var(--kt-color-key-white))]',
    black: 'bg-[color-mix(in_oklab,var(--kt-color-hand-left)_30%,var(--kt-color-key-black))]',
  },
  right: {
    white: 'bg-[color-mix(in_oklab,var(--kt-color-hand-right)_30%,var(--kt-color-key-white))]',
    black: 'bg-[color-mix(in_oklab,var(--kt-color-hand-right)_30%,var(--kt-color-key-black))]',
  },
  none: {
    white: 'bg-[color-mix(in_oklab,var(--kt-color-accent)_30%,var(--kt-color-key-white))]',
    black: 'bg-[color-mix(in_oklab,var(--kt-color-accent)_30%,var(--kt-color-key-black))]',
  },
};
const wrong = {
  white: 'bg-[color-mix(in_oklab,var(--kt-color-judge-miss)_45%,var(--kt-color-key-white))]',
  black: 'bg-[color-mix(in_oklab,var(--kt-color-judge-miss)_45%,var(--kt-color-key-black))]',
};

export function Keyboard({
  from = 48,
  to = 72,
  states = {},
  labels = 'none',
  tonic = 0,
  computerKeys,
  height = 140,
  onNote,
}: KeyboardProps) {
  const { keys } = keyGeometry(from, to);
  // pointerId -> midi key that pointer pressed, so note-off only follows a matching note-on.
  const pressedBy = useRef(new Map<number, number>());
  const release = (pointerId: number, midi: number) => {
    if (pressedBy.current.get(pointerId) !== midi) return;
    pressedBy.current.delete(pointerId);
    onNote?.(midi, false);
  };
  const ordered = [...keys].sort((a, b) => Number(a.black) - Number(b.black));
  return (
    <div
      role="group"
      aria-label="Piano keyboard"
      className="relative w-full select-none rounded-md bg-highway-bg"
      style={{ height }}
    >
      {ordered.map((k) => {
        const mark = states[k.midi] ?? { state: 'idle' as const };
        const kind = k.black ? 'black' : 'white';
        const pressedLike = mark.state === 'pressed';
        const label = formatPitchLabel(k.midi, labels, tonic) || undefined;
        const mapped = computerKeys?.[k.midi];
        return (
          <div
            key={k.midi}
            data-midi={k.midi}
            data-state={mark.state}
            onPointerDown={
              onNote
                ? (e) => {
                    pressedBy.current.set(e.pointerId, k.midi);
                    onNote(k.midi, true);
                  }
                : undefined
            }
            onPointerUp={onNote ? (e) => release(e.pointerId, k.midi) : undefined}
            onPointerLeave={onNote ? (e) => release(e.pointerId, k.midi) : undefined}
            onPointerCancel={onNote ? (e) => release(e.pointerId, k.midi) : undefined}
            className={cn(
              'absolute top-0 flex flex-col items-center justify-end gap-0.5 pb-2 text-xs',
              'transition-colors duration-(--kt-motion-fast) ease-out',
              k.black
                ? 'z-10 rounded-b-sm border border-highway-bg text-on-key-black'
                : 'rounded-b-sm border border-highway-bg text-on-key-white',
              k.black ? 'bg-key-black' : 'bg-key-white',
              pressedLike && tint[mark.hand ?? 'none'][kind],
              mark.state === 'wrong' && wrong[kind],
             
            )}
            style={{ left: `${k.left}%`, width: `${k.width}%`, height: k.black ? '62%' : '100%' }}
          >
            {mark.state === 'correct' ? (
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-b-sm text-judge-perfect shadow-glow" />
            ) : null}
            {mark.state === 'target' ? (
              <span
                aria-hidden="true"
                className={cn(
                  'mb-1 size-3 rounded-pill',
                  mark.hand === 'left' ? 'bg-hand-left' : mark.hand === 'right' ? 'bg-hand-right' : 'bg-accent',
                )}
              />
            ) : null}
            {mapped ? <span className="rounded-sm border border-current px-1 opacity-80">{mapped}</span> : null}
            {label ? (
              <span>{label}</span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
