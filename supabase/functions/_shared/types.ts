/**
 * The few shared types scoring.ts needs. In the app these live in app/src/core/types.ts (a much larger file);
 * `npm run sync:shared` points the copied scoring.ts here, and a test checks the unions still match the app's.
 */
export type Mode = 'melody' | 'rhythm' | 'performance';
export type Hand = 'left' | 'right' | 'both';
export type Judgment = 'perfect' | 'great' | 'good' | 'miss';
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';
