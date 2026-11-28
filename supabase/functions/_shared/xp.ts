/**
 * XP, levels and achievements, server side. Mirrors app/src/core/web/player.ts and docs/engine.md exactly
 * (a test compares the two). The SQL function level_for_xp in migration 2 is the same curve.
 */

/** XP needed to go from level n to level n+1. */
export const xpForLevel = (n: number) => 100 + 50 * (n - 1);

export function levelForXp(xp: number): { level: number; xpIntoLevel: number; xpForLevel: number } {
  let level = 1;
  let left = Math.max(0, Math.floor(xp));
  while (left >= xpForLevel(level)) {
    left -= xpForLevel(level);
    level++;
  }
  return { level, xpIntoLevel: left, xpForLevel: xpForLevel(level) };
}

export type RankedMode = 'rhythm' | 'performance';
const MODE_FACTOR: Record<RankedMode | 'melody', number> = { melody: 0.5, rhythm: 1.0, performance: 1.2 };
export const NEW_BEST_XP = 25;
export const FIRST_CLEAR_XP = 50;

/** engine.md: xp = round(score x (0.5 + difficulty / 10) x modeFactor), plus 25 for a new best and 50 for a chart's first clear. */
export function xpFor(r: { mode: RankedMode | 'melody'; score: number; newBest: boolean }, difficulty: number | null, firstClear: boolean): number {
  const base = Math.round(r.score * (0.5 + (difficulty ?? 1) / 10) * MODE_FACTOR[r.mode]);
  return base + (r.newBest ? NEW_BEST_XP : 0) + (firstClear ? FIRST_CLEAR_XP : 0);
}

/** What the database knows about the player's history on this chart (from run_context). */
export interface RunContext {
  best_score: number | null;
  prior_clear: boolean;
  /** Distinct charts with a verified run, not counting the run being recorded. */
  distinct_charts: number;
  is_daily: boolean;
}

export interface RunFacts {
  mode: RankedMode;
  hand: 'left' | 'right' | 'both';
  score: number;
  grade: string;
  maxCombo: number;
  counts: { perfect: number; great: number; good: number; miss: number };
}

/** The XP a verified run earns. A first run on a chart is also a new best. */
export function xpForRun(run: RunFacts, ctx: RunContext, difficulty: number | null): number {
  const newBest = ctx.best_score === null || run.score > ctx.best_score;
  return xpFor({ mode: run.mode, score: run.score, newBest }, difficulty, !ctx.prior_clear);
}

/** Achievement keys this verified run qualifies for. The database only records the ones the player does not have yet. */
export function achievementsFor(run: RunFacts, ctx: RunContext): string[] {
  const keys = ['first_song'];
  const distinct = ctx.distinct_charts + (ctx.prior_clear ? 0 : 1);
  if (distinct >= 10) keys.push('ten_songs');
  if (run.counts.miss === 0) keys.push('full_combo');
  if (run.grade === 'S') keys.push('s_rank');
  if (run.maxCombo >= 100) keys.push('combo_100');
  if (run.counts.perfect >= 50) keys.push('perfect_50');
  if (run.hand === 'both') keys.push('both_hands');
  if (ctx.is_daily) keys.push('daily_first');
  return keys;
}
