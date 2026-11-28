import clsx, { type ClassValue } from 'clsx';

export const cn = (...inputs: ClassValue[]): string => clsx(inputs);

/** Focus ring for native elements: 2px accent ring, 2px offset in the page colour. */
export const focusRing =
  'outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

/** Same ring for React Aria Components, which expose data-focus-visible. */
export const focusRingData =
  'outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-accent data-[focus-visible]:ring-offset-2 data-[focus-visible]:ring-offset-bg';

/** Lucide defaults: 20px in UI, 16px inline, stroke 1.75. */
export const ic = { size: 20, strokeWidth: 1.75, 'aria-hidden': true } as const;
export const icSm = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const;

export type Hand = 'left' | 'right';
export type JudgeKind = 'perfect' | 'great' | 'good' | 'miss';
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';

export const judgeText: Record<JudgeKind, string> = {
  perfect: 'text-judge-perfect',
  great: 'text-judge-great',
  good: 'text-judge-good',
  miss: 'text-judge-miss',
};
export const judgeBg: Record<JudgeKind, string> = {
  perfect: 'bg-judge-perfect',
  great: 'bg-judge-great',
  good: 'bg-judge-good',
  miss: 'bg-judge-miss',
};
export const judgeLabel: Record<JudgeKind, string> = {
  perfect: 'Perfect',
  great: 'Great',
  good: 'Good',
  miss: 'Miss',
};
