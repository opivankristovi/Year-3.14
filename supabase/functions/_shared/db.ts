/**
 * The database as the functions see it: a handful of typed methods over the service-role SQL functions of migration 2 and 5.
 * Everything goes through `rpc(name, args)` (production: supabase-js `.rpc`; tests: PGlite), so this adapter is covered by
 * the same tests as the SQL it calls.
 */
import type { RunContext } from './xp.ts';
import type { RateLimitPort } from './ratelimit.ts';

export type Rpc = (name: string, args?: Record<string, unknown>) => Promise<unknown>;

export interface RunResult {
  runId: string;
  status: 'verified' | 'rejected' | 'flagged' | 'pending';
  reason: string | null;
  rank: number | null;
  xpGained: number;
  level: number;
  achievements: string[];
}

export interface RunRow {
  id: string;
  user_id: string;
  chart_id: string;
  client_run_id: string;
  mode: 'rhythm' | 'performance';
  speed_pct: number;
  score: number;
  points: number;
  accuracy_pct: number;
  grade: string;
  max_combo: number;
  perfect: number;
  great: number;
  good: number;
  miss: number;
  status: 'verified' | 'rejected' | 'flagged';
  reject_reason: string | null;
  replay_path: string | null;
  app_version: string;
  scoring_version: number;
  played_at: string;
}

export interface ChartRow {
  id: string;
  difficulty: number | null;
  isCatalogue: boolean;
}

export interface RunsPort {
  getRunResult(userId: string, clientRunId: string): Promise<RunResult | null>;
  upsertChart(hash: string, hand: string, noteCount: number, durationMs: number): Promise<ChartRow>;
  runContext(userId: string, chartId: string, mode: string, playedAt: string): Promise<RunContext>;
  /** `inserted` is false when another request recorded the same (user, clientRunId) first: the stored result is returned. */
  recordRun(run: RunRow, xp: number, achievements: string[]): Promise<RunResult & { inserted: boolean }>;
}

export interface SteamPort {
  link(userId: string, steamId: string): Promise<'ok' | 'conflict'>;
}

export interface ReplayRefsPort {
  /** Of these object names, the ones some run points at. */
  inUse(paths: string[]): Promise<string[]>;
}

type Obj = Record<string, unknown>;

function toResult(r: Obj): RunResult {
  return {
    runId: String(r.run_id),
    status: r.status as RunResult['status'],
    reason: (r.reason as string | null) ?? null,
    rank: r.rank === null || r.rank === undefined ? null : Number(r.rank),
    xpGained: Number(r.xp_gained ?? 0),
    level: Number(r.level ?? 1),
    achievements: (r.achievements as string[] | undefined) ?? [],
  };
}

export function createDb(rpc: Rpc): RateLimitPort & RunsPort & SteamPort & ReplayRefsPort {
  return {
    async hit(key, max, windowSeconds) {
      return (await rpc('hit_rate_limit', { p_key: key, p_max: max, p_window_seconds: windowSeconds })) === true;
    },

    async getRunResult(userId, clientRunId) {
      const r = (await rpc('get_run_result', { p_user: userId, p_client_run_id: clientRunId })) as Obj | null;
      return r ? toResult(r) : null;
    },
    async upsertChart(hash, hand, noteCount, durationMs) {
      const r = (await rpc('upsert_chart', { p_hash: hash, p_hand: hand, p_note_count: noteCount, p_duration_ms: durationMs })) as Obj;
      return { id: String(r.id), difficulty: r.difficulty === null ? null : Number(r.difficulty), isCatalogue: r.is_catalogue === true };
    },
    async runContext(userId, chartId, mode, playedAt) {
      return (await rpc('run_context', { p_user: userId, p_chart_id: chartId, p_mode: mode, p_played_at: playedAt })) as RunContext;
    },
    async recordRun(run, xp, achievements) {
      const r = (await rpc('record_run', { p_run: run, p_xp: xp, p_achievements: achievements })) as Obj;
      return { ...toResult(r), inserted: r.inserted === true };
    },

    async link(userId, steamId) {
      return (await rpc('link_steam', { p_user: userId, p_steam_id: steamId })) === 'conflict' ? 'conflict' : 'ok';
    },

    async inUse(paths) {
      if (!paths.length) return [];
      return ((await rpc('replay_paths_in_use', { p_paths: paths })) as string[] | null) ?? [];
    },
  };
}
