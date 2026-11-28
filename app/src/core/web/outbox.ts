/**
 * The upload outbox: ranked, completed runs wait here (IndexedDB) until the server has verified them.
 *
 * Rules (the README (Online features), "Client"):
 *  - only completed rhythm / performance runs at 100% speed with a played hand are queued, and only in a build with an online service;
 *  - a run is sent with `submit-run`, keyed by its session id, so sending it twice is harmless (the server answers with the stored result);
 *  - a 4xx answer is final: the run is marked rejected locally and leaves the queue (429 and 408 are retried, and so is 401 once the user signs in again);
 *  - a 5xx answer or no network keeps the run queued and retries it with exponential backoff, at most one hour apart.
 *
 * Everything impure (store, client, clock, network state) is injected so the rules can be tested with fakes.
 */
import type { ChartNote, SessionResult, SyncSummary, OutboxStatus } from '../types';
import { db, type OutboxRec } from './db';
import type { ReplayLog } from './scoring';
import { SCORING_VERSION } from './scoring';
import type { SupabaseLike } from './supabase';

export const APP_VERSION = '0.1.0';
export const MAX_BACKOFF_MS = 60 * 60 * 1000;
export const BASE_BACKOFF_MS = 30 * 1000;
/** The server rejects bodies over 2 MB and more than this many notes. */
export const MAX_NOTES = 20_000;

export interface SubmitRunBody {
  clientRunId: string;
  chartHash: string;
  hand: 'left' | 'right' | 'both';
  mode: 'rhythm' | 'performance';
  speedPct: number;
  appVersion: string;
  scoringVersion: number;
  playedAt: string;
  notes: { pitch: number; startMs: number; durMs: number }[];
  log: ReplayLog;
  claimed: {
    score: number;
    points: number;
    accuracy: number;
    grade: SessionResult['grade'];
    maxCombo: number;
    counts: SessionResult['counts'];
  };
}

export type SubmitStatus = 'verified' | 'rejected' | 'flagged';
export interface SubmitResponse {
  status: SubmitStatus;
  reason?: string;
  runId?: string;
  rank?: number;
  xpGained?: number;
  level?: number;
  achievements?: string[];
}

/* ------------------------------------------------------------------ pure rules */

/** Is this finished run one that should be uploaded? */
export function shouldQueue(r: Pick<SessionResult, 'mode' | 'hand' | 'speedPct' | 'completed' | 'ranked'>): boolean {
  return (
    r.completed &&
    r.ranked &&
    r.speedPct === 100 &&
    (r.mode === 'rhythm' || r.mode === 'performance') &&
    (r.hand === 'left' || r.hand === 'right' || r.hand === 'both')
  );
}

export function buildSubmitBody(args: { result: SessionResult; log: ReplayLog; playable: readonly Pick<ChartNote, 'pitch' | 'startMs' | 'durMs'>[]; playedAt: number }): SubmitRunBody | null {
  const { result: r, log, playable, playedAt } = args;
  if (!shouldQueue(r) || playable.length > MAX_NOTES) return null;
  return {
    clientRunId: r.sessionId,
    chartHash: r.chartHash,
    hand: r.hand as 'left' | 'right' | 'both',
    mode: r.mode as 'rhythm' | 'performance',
    speedPct: r.speedPct,
    appVersion: APP_VERSION,
    scoringVersion: log.scoringVersion ?? SCORING_VERSION,
    playedAt: new Date(playedAt).toISOString(),
    // Rounded to 1 ms: the chart hash is computed from rounded times, and the server checks it.
    notes: playable.map((n) => ({ pitch: n.pitch, startMs: Math.round(n.startMs), durMs: Math.round(n.durMs) })),
    log,
    claimed: { score: r.score, points: r.points, accuracy: r.accuracy, grade: r.grade, maxCombo: r.maxCombo, counts: r.counts },
  };
}

/** Delay before attempt number `attempts + 1`: 30 s, 1 min, 2 min ... capped at one hour. */
export function backoffMs(attempts: number): number {
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.max(0, attempts - 1));
}

export interface Classified {
  /** final: the server said no, do not retry. retry: try again later. auth: not signed in (or the token expired). */
  kind: 'final' | 'retry' | 'auth';
  status: number | null;
  code: string | null;
  message: string;
}

/** Turns what `functions.invoke` returned in `error` into a decision. Works for supabase-js errors and for plain fakes. */
export async function classifyInvokeError(error: { name?: string; message?: string; context?: unknown }): Promise<Classified> {
  const ctx = error.context as { status?: number; json?: () => Promise<unknown> } | undefined;
  const status = typeof ctx?.status === 'number' ? ctx.status : null;
  let code: string | null = null;
  let message = error.message || 'The server could not be reached';
  if (status !== null && ctx?.json) {
    try {
      const body = (await ctx.json()) as { error?: { code?: string; message?: string } };
      code = body?.error?.code ?? null;
      message = body?.error?.message ?? message;
    } catch {
      /* the body was not JSON; keep the generic message */
    }
  }
  if (status === null) return { kind: 'retry', status, code, message }; // network, relay or fetch error
  if (status === 401) return { kind: 'auth', status, code, message: 'Sign in again to send your runs.' };
  if (status >= 500 || status === 408 || status === 429) return { kind: 'retry', status, code, message };
  return { kind: 'final', status, code, message };
}

/* ------------------------------------------------------------------ the engine */

export interface OutboxStore {
  put(rec: OutboxRec): Promise<void>;
  all(): Promise<OutboxRec[]>;
  delete(clientRunId: string): Promise<void>;
  clear(): Promise<void>;
  meta(): Promise<{ lastSyncAt: number | null; lastError: string | null }>;
  setMeta(m: { lastSyncAt: number | null; lastError: string | null }): Promise<void>;
}

/** Writes what happened to a run back to the local saved session. */
export interface RunSink {
  mark(sessionId: string, state: SessionResult['uploadState'], detail?: { rank?: number; reason?: string }): Promise<void>;
}

export interface OutboxDeps {
  store: OutboxStore;
  sink: RunSink;
  client(): SupabaseLike | null;
  signedIn(): Promise<boolean>;
  isOnline(): boolean;
  now(): number;
  /** Called whenever the queue length, last sync or last error changes. */
  onChange?(status: OutboxStatus): void;
}

export interface Outbox {
  enqueue(body: SubmitRunBody): Promise<void>;
  status(): Promise<OutboxStatus>;
  sync(opts?: { force?: boolean }): Promise<SyncSummary>;
  /** Drops everything that is queued and marks those runs local again (after the account is deleted). */
  purge(): Promise<void>;
}

const zero = (): SyncSummary => ({ sent: 0, verified: 0, rejected: 0, flagged: 0 });

export function createOutbox(deps: OutboxDeps): Outbox {
  let running: Promise<SyncSummary> | null = null;

  const status = async (): Promise<OutboxStatus> => {
    const [rows, meta] = await Promise.all([deps.store.all(), deps.store.meta()]);
    return { queued: rows.length, lastSyncAt: meta.lastSyncAt, lastError: meta.lastError };
  };
  const changed = async () => deps.onChange?.(await status());

  const run = async (force: boolean): Promise<SyncSummary> => {
    const sum = zero();
    const client = deps.client();
    if (!client || !deps.isOnline() || !(await deps.signedIn())) return sum;
    const now = deps.now();
    const rows = (await deps.store.all()).sort((a, b) => a.createdAt - b.createdAt);
    const meta = await deps.store.meta();
    let lastError: string | null = meta.lastError;
    let answered = false;

    for (const row of rows) {
      if (!force && row.nextAttemptAt > now) continue;
      await deps.sink.mark(row.clientRunId, 'sent'); // in flight
      const res = await client.functions.invoke('submit-run', { body: row.payload }).catch((e: unknown) => ({ data: null, error: { message: e instanceof Error ? e.message : String(e) } }));

      if (!res.error) {
        const out = res.data as SubmitResponse | null;
        answered = true;
        lastError = null;
        if (out?.status === 'verified') {
          sum.verified++;
          await deps.sink.mark(row.clientRunId, 'verified', { rank: out.rank });
        } else if (out?.status === 'flagged') {
          sum.flagged++;
          await deps.sink.mark(row.clientRunId, 'flagged', { reason: out.reason });
        } else {
          sum.rejected++;
          await deps.sink.mark(row.clientRunId, 'rejected', { reason: out?.reason ?? 'The server did not accept this run.' });
        }
        sum.sent++;
        await deps.store.delete(row.clientRunId);
        continue;
      }

      const c = await classifyInvokeError(res.error);
      if (c.kind === 'final') {
        answered = true;
        sum.rejected++;
        sum.sent++;
        await deps.sink.mark(row.clientRunId, 'rejected', { reason: c.message });
        await deps.store.delete(row.clientRunId);
        continue;
      }
      // retry or auth: keep it, back off, and stop for now (the same trouble would hit every other run)
      const attempts = row.attempts + 1;
      await deps.store.put({ ...row, attempts, nextAttemptAt: deps.now() + backoffMs(attempts), lastError: c.message });
      await deps.sink.mark(row.clientRunId, 'queued');
      lastError = c.message;
      break;
    }

    await deps.store.setMeta({ lastSyncAt: answered || rows.length === 0 ? deps.now() : meta.lastSyncAt, lastError });
    await changed();
    return sum;
  };

  return {
    async enqueue(body) {
      await deps.store.put({ clientRunId: body.clientRunId, payload: body, attempts: 0, nextAttemptAt: 0, createdAt: deps.now(), lastError: null });
      await changed();
    },
    status,
    sync(opts) {
      // One sync at a time; a second caller shares the running one.
      running ??= run(!!opts?.force).finally(() => {
        running = null;
      });
      return running;
    },
    async purge() {
      await running?.catch(() => undefined); // let a send in flight finish first, or it would put its run back
      const rows = await deps.store.all();
      await deps.store.clear();
      for (const r of rows) await deps.sink.mark(r.clientRunId, 'local');
      await deps.store.setMeta({ lastSyncAt: null, lastError: null });
      await changed();
    },
  };
}

/* ------------------------------------------------------------------ IndexedDB wiring */

const META_KEY = 'outboxMeta';

export const idbOutboxStore: OutboxStore = {
  async put(rec) {
    await (await db()).put('outbox', rec);
  },
  async all() {
    return (await db()).getAll('outbox');
  },
  async delete(id) {
    await (await db()).delete('outbox', id);
  },
  async clear() {
    await (await db()).clear('outbox');
  },
  async meta() {
    const m = (await (await db()).get('settings', META_KEY)) as { lastSyncAt: number | null; lastError: string | null } | undefined;
    return m ?? { lastSyncAt: null, lastError: null };
  },
  async setMeta(m) {
    await (await db()).put('settings', m, META_KEY);
  },
};

export const idbRunSink: RunSink = {
  async mark(sessionId, state, detail) {
    const d = await db();
    const rec = await d.get('sessions', sessionId);
    if (!rec) return;
    const result: SessionResult = { ...rec.result, uploadState: state };
    if (detail && (detail.rank !== undefined || detail.reason !== undefined)) result.uploadDetail = { ...detail, at: Date.now() };
    await d.put('sessions', { ...rec, result });
  },
};
