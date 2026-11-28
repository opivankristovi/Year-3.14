/**
 * POST submit-run: verify a finished ranked run and record it.
 *
 * The client sends the playable notes of the chart and its input log. The server checks that the notes hash to the claimed
 * chart (so the player cannot score against an easier chart), re-scores the log with the same scoring.ts as the app, and
 * compares the result with what the client claims. The notes are used for this and then dropped: they are never stored or logged.
 */
import { requireUser, type AuthPort } from '../_shared/auth.ts';
import { chartHash } from '../_shared/chart-hash.ts';
import type { RateLimitPort } from '../_shared/ratelimit.ts';
import { enforce, userKey } from '../_shared/ratelimit.ts';
import type { RunResult, RunRow, RunsPort } from '../_shared/db.ts';
import { gzip } from '../_shared/gzip.ts';
import { endpoint, HttpError, json, readJson } from '../_shared/http.ts';
import { looksInhuman, rescore, timingStats } from '../_shared/rescore.ts';
import { SCORING_VERSION, type ReplayLog, type ScoreSummary, type ScoringNote } from '../_shared/scoring.ts';
import { MAX_REPLAY_GZIP_BYTES, MAX_SUBMIT_BYTES, parseBody, submitRunSchema, type SubmitRunBody } from '../_shared/schemas.ts';
import { achievementsFor, xpForRun } from '../_shared/xp.ts';

export const RATE_PER_MINUTE = 30;
export const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
/** Clocks drift; a run "from the future" by a few minutes is just a fast clock. */
export const FUTURE_SKEW_MS = 5 * 60 * 1000;

export interface ReplayStore {
  put(path: string, bytes: Uint8Array): Promise<void>;
}

export interface SubmitRunDeps {
  auth: AuthPort;
  db: RateLimitPort & RunsPort;
  replays: ReplayStore;
  now: () => Date;
  randomUUID: () => string;
}

const sameNumber = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** Does what the client claims equal what the server computed? */
export function claimMatches(s: ScoreSummary, c: SubmitRunBody['claimed']): boolean {
  return (
    s.score === c.score &&
    sameNumber(s.points, c.points) &&
    sameNumber(s.accuracy, c.accuracy) &&
    s.grade === c.grade &&
    s.maxCombo === c.maxCombo &&
    s.counts.perfect === c.counts.perfect &&
    s.counts.great === c.counts.great &&
    s.counts.good === c.counts.good &&
    s.counts.miss === c.counts.miss
  );
}

function response(r: RunResult): Response {
  return json({
    status: r.status,
    ...(r.reason ? { reason: r.reason } : {}),
    runId: r.runId,
    ...(r.rank !== null ? { rank: r.rank } : {}),
    xpGained: r.xpGained,
    level: r.level,
    achievements: r.achievements,
  });
}

export function submitRunHandler(deps: SubmitRunDeps) {
  return endpoint(async (req) => {
    const userId = await requireUser(req, deps.auth);
    await enforce(deps.db, userKey('submit-run', userId), RATE_PER_MINUTE, 60);
    const body = parseBody(submitRunSchema, await readJson(req, MAX_SUBMIT_BYTES));

    // A repeat upload (the outbox retries) gets the stored answer back, before any other work.
    const prior = await deps.db.getRunResult(userId, body.clientRunId);
    if (prior) return response(prior);

    const now = deps.now().getTime();
    const played = new Date(body.playedAt);
    if (played.getTime() > now + FUTURE_SKEW_MS) throw new HttpError(400, 'played_at_in_future', 'playedAt is in the future.');
    if (now - played.getTime() > MAX_AGE_MS) throw new HttpError(400, 'played_at_too_old', 'Runs older than 30 days are not accepted.');

    const { log } = body;
    if (log.chartHash !== body.chartHash || log.mode !== body.mode || log.hand !== body.hand || log.speedPct !== body.speedPct || log.scoringVersion !== body.scoringVersion) {
      throw new HttpError(400, 'log_mismatch', 'The replay log does not match the run it belongs to.');
    }
    if (body.scoringVersion !== SCORING_VERSION) {
      throw new HttpError(400, 'unsupported_scoring_version', 'This scoring version is not supported by the server.', {}, { supported: SCORING_VERSION });
    }

    // The notes must be the chart they claim to be.
    if ((await chartHash(body.notes, body.hand)) !== body.chartHash) {
      throw new HttpError(400, 'chart_hash_mismatch', 'The notes do not match chartHash.');
    }

    // Chart order: by start, then pitch. The client's note ids follow that order, which the judge's tie-breaks rely on.
    const playable: ScoringNote[] = body.notes
      .map((n, i) => ({ n, i }))
      .sort((a, b) => a.n.startMs - b.n.startMs || a.n.pitch - b.n.pitch || a.i - b.i)
      .map(({ n }, id) => ({ id, pitch: n.pitch, startMs: n.startMs, durMs: n.durMs }));
    const durationMs = Math.max(1, Math.ceil(body.notes.reduce((m, n) => Math.max(m, n.startMs + n.durMs), 0)));
    const noteCount = body.notes.length;

    const { summary, offsetsMs } = rescore(playable, log as ReplayLog);

    let status: 'verified' | 'rejected' | 'flagged' = 'verified';
    let reason: string | null = null;
    if (log.controls.length > 0) {
      // Ranked runs have no seeks, loops or speed changes; a log with any is not a ranked run.
      status = 'rejected';
      reason = 'controls_not_allowed';
    } else if (!claimMatches(summary, body.claimed)) {
      status = 'rejected';
      reason = 'score_mismatch';
    } else if (looksInhuman(timingStats(offsetsMs))) {
      status = 'flagged';
      reason = 'inhuman_timing';
    }

    const runId = deps.randomUUID();
    let replayPath: string | null = null;
    if (status !== 'rejected') {
      const bytes = await gzip(new TextEncoder().encode(JSON.stringify(log)));
      if (bytes.byteLength > MAX_REPLAY_GZIP_BYTES) throw new HttpError(413, 'replay_too_large', 'The replay is larger than 1 MB.');
      replayPath = `${userId}/${runId}.json.gz`;
      await deps.replays.put(replayPath, bytes);
    }

    const chart = await deps.db.upsertChart(body.chartHash, body.hand, noteCount, durationMs);

    let xp = 0;
    let achievements: string[] = [];
    if (status === 'verified') {
      const facts = { mode: body.mode, hand: body.hand, score: summary.score, grade: summary.grade, maxCombo: summary.maxCombo, counts: summary.counts };
      const ctx = await deps.db.runContext(userId, chart.id, body.mode, played.toISOString());
      xp = xpForRun(facts, ctx, chart.difficulty);
      achievements = achievementsFor(facts, ctx);
    }

    const row: RunRow = {
      id: runId,
      user_id: userId,
      chart_id: chart.id,
      client_run_id: body.clientRunId,
      mode: body.mode,
      speed_pct: body.speedPct,
      score: summary.score,
      points: Math.round(summary.points),
      accuracy_pct: summary.accuracy,
      grade: summary.grade,
      max_combo: summary.maxCombo,
      perfect: summary.counts.perfect,
      great: summary.counts.great,
      good: summary.counts.good,
      miss: summary.counts.miss,
      status,
      reject_reason: reason,
      replay_path: replayPath,
      app_version: body.appVersion,
      scoring_version: body.scoringVersion,
      played_at: played.toISOString(),
    };
    const stored = await deps.db.recordRun(row, xp, achievements);
    return response(stored);
  });
}
