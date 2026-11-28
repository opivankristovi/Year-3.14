/** In-memory stand-ins for the ports the handlers depend on. */
import type { AuthPort } from '../../functions/_shared/auth.ts';
import type { ChartRow, ReplayRefsPort, RunResult, RunRow, RunsPort, SteamPort } from '../../functions/_shared/db.ts';
import type { RateLimitPort } from '../../functions/_shared/ratelimit.ts';
import type { RunContext } from '../../functions/_shared/xp.ts';

export function fakeAuth(tokens: Record<string, string>): AuthPort {
  return { getUserId: async (jwt) => tokens[jwt] ?? null };
}

/** Counts hits per key; denies once a key has been hit more than `max` times. `deny` forces refusals. */
export class FakeRateLimit implements RateLimitPort {
  hits = new Map<string, number>();
  calls: { key: string; max: number; windowSeconds: number }[] = [];
  deny = false;
  async hit(key: string, max: number, windowSeconds: number) {
    this.calls.push({ key, max, windowSeconds });
    const n = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, n);
    return !this.deny && n <= max;
  }
}

export class FakeRuns extends FakeRateLimit implements RunsPort {
  charts = new Map<string, ChartRow & { hand: string; noteCount: number; durationMs: number }>();
  runs: RunRow[] = [];
  results = new Map<string, RunResult>();
  context: RunContext = { best_score: null, prior_clear: false, distinct_charts: 0, is_daily: false };
  xpAwarded: { xp: number; achievements: string[] }[] = [];
  chartOverrides: Partial<ChartRow> = {};
  level = 1;

  private key = (u: string, c: string) => `${u}:${c}`;
  async getRunResult(userId: string, clientRunId: string) {
    return this.results.get(this.key(userId, clientRunId)) ?? null;
  }
  async upsertChart(hash: string, hand: string, noteCount: number, durationMs: number) {
    let c = this.charts.get(hash);
    if (!c) {
      c = { id: `chart-${this.charts.size + 1}`, difficulty: null, isCatalogue: false, hand, noteCount, durationMs, ...this.chartOverrides };
      this.charts.set(hash, c);
    }
    return { id: c.id, difficulty: c.difficulty, isCatalogue: c.isCatalogue };
  }
  async runContext() {
    return this.context;
  }
  async recordRun(run: RunRow, xp: number, achievements: string[]) {
    const existing = this.results.get(this.key(run.user_id, run.client_run_id));
    if (existing) return { ...existing, inserted: false };
    this.runs.push(run);
    const verified = run.status === 'verified';
    this.xpAwarded.push({ xp: verified ? xp : 0, achievements: verified ? achievements : [] });
    const result: RunResult = {
      runId: run.id,
      status: run.status,
      reason: run.reject_reason,
      rank: verified && run.speed_pct === 100 ? 1 : null,
      xpGained: verified ? xp : 0,
      level: this.level,
      achievements: verified ? achievements : [],
    };
    this.results.set(this.key(run.user_id, run.client_run_id), result);
    return { ...result, inserted: true };
  }
}

export class FakeStore {
  objects = new Map<string, Uint8Array>();
  failNext = false;
  async put(path: string, bytes: Uint8Array) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('storage down');
    }
    this.objects.set(path, bytes);
  }
}

export class FakeSteamDb extends FakeRateLimit implements SteamPort {
  links = new Map<string, string>(); // steamId -> userId
  async link(userId: string, steamId: string) {
    const owner = this.links.get(steamId);
    if (owner && owner !== userId) return 'conflict' as const;
    this.links.set(steamId, userId);
    return 'ok' as const;
  }
}

export class FakeReplayRefs implements ReplayRefsPort {
  used = new Set<string>();
  async inUse(paths: string[]) {
    return paths.filter((p) => this.used.has(p));
  }
}

/** A `fetch` that answers from a script and records what it was asked. */
export function fakeFetch(answer: (url: string, init?: RequestInit) => { status?: number; body?: unknown } | Error) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const a = answer(url, init);
    if (a instanceof Error) throw a;
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  };
  return Object.assign(fn, { calls });
}
