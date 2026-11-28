import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { gunzipSync } from 'node:zlib';
import { chartHash } from '../../supabase/functions/_shared/chart-hash.ts';
import { looksInhuman, rescore, timingStats } from '../../supabase/functions/_shared/rescore.ts';
import { SCORING_VERSION, type ReplayLog, type ScoringNote } from '../../supabase/functions/_shared/scoring.ts';
import { submitRunSchema } from '../../supabase/functions/_shared/schemas.ts';
import { achievementsFor, levelForXp, xpForRun } from '../../supabase/functions/_shared/xp.ts';
import { buildSeed, type CatalogueChart } from '../../supabase/scripts/seed-data.ts';

export const SUPABASE_MOCK_ORIGIN = 'http://127.0.0.1:54399';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CATALOGUE = JSON.parse(readFileSync(join(REPO_ROOT, 'supabase', 'seed', 'catalogue.json'), 'utf8')) as CatalogueChart[];

export interface MockUser {
  id: string;
  email: string;
  displayName: string;
  xp: number;
  level: number;
  steamId: string | null;
  achievements: Set<string>;
}

export interface StoredRun {
  id: string;
  userId: string;
  chartHash: string;
  clientRunId: string;
  mode: 'rhythm' | 'performance';
  speedPct: number;
  score: number;
  points: number;
  accuracy: number;
  grade: string;
  maxCombo: number;
  status: 'verified' | 'rejected' | 'flagged';
  reason: string | null;
  playedAt: string;
  replayBytes?: Buffer;
}

export class MockSupabaseServer {
  users = new Map<string, MockUser>();
  tokens = new Map<string, string>(); // token -> userId
  pkceCodes = new Map<string, { userId: string; used: boolean }>();
  runs: StoredRun[] = [];
  reports: Record<string, unknown>[] = [];
  daily: { day: string; chartHash: string; mode: 'rhythm' | 'performance' } | null = null;
  otpRequests: string[] = [];
  submitCalls = 0;
  signOutCalls: { scope: string }[] = [];
  delayMs = 0;
  forceOtpRateLimit = false;
  forceSubmitError: number | null = null;
  forceDailyError: number | null = null;
  forceNextCodeExpired = false;
  nextAuthorizeUserId: string | null = null;
  allowedHttpErrorStatuses = new Set<number>();
  allowOfflineErrors = false;

  readonly primaryUserId = '11111111-1111-4111-8111-111111111111';
  readonly rivalUserId = '22222222-2222-4222-8222-222222222222';

  constructor() {
    this.reset();
  }

  reset(today = new Date()) {
    this.users.clear();
    this.tokens.clear();
    this.pkceCodes.clear();
    this.runs = [];
    this.reports = [];
    this.otpRequests = [];
    this.submitCalls = 0;
    this.signOutCalls = [];
    this.delayMs = 0;
    this.forceOtpRateLimit = false;
    this.forceSubmitError = null;
    this.forceDailyError = null;
    this.forceNextCodeExpired = false;
    this.nextAuthorizeUserId = null;
    this.allowedHttpErrorStatuses.clear();
    this.allowOfflineErrors = false;

    const seed = buildSeed(CATALOGUE, today);
    seed.players.forEach((p, idx) => {
      const uid = `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`;
      this.users.set(uid, {
        id: uid,
        email: p.email,
        displayName: p.displayName,
        xp: p.xp,
        level: p.level,
        steamId: null,
        achievements: new Set(p.achievements),
      });
      for (const r of p.runs) {
        this.runs.push({
          id: r.clientRunId,
          userId: uid,
          chartHash: r.chartHash,
          clientRunId: r.clientRunId,
          mode: r.mode,
          speedPct: 100,
          score: r.score,
          points: r.points,
          accuracy: r.accuracy,
          grade: r.grade,
          maxCombo: r.maxCombo,
          status: 'verified',
          reason: null,
          playedAt: r.playedAt,
        });
      }
    });

    this.users.set(this.primaryUserId, {
      id: this.primaryUserId,
      email: 'player@keystrike.test',
      displayName: 'TestPlayer',
      xp: 0,
      level: 1,
      steamId: null,
      achievements: new Set(),
    });
    this.users.set(this.rivalUserId, {
      id: this.rivalUserId,
      email: 'rival@keystrike.test',
      displayName: 'RivalPlayer',
      xp: 0,
      level: 1,
      steamId: null,
      achievements: new Set(),
    });

    this.daily = {
      day: today.toISOString().slice(0, 10),
      chartHash: CATALOGUE[0]!.chart_hash,
      mode: 'performance',
    };
  }

  allowHttpStatus(...codes: number[]) {
    for (const c of codes) this.allowedHttpErrorStatuses.add(c);
  }

  makeJwt(userId: string): string {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        sub: userId,
        aud: 'authenticated',
        role: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString('base64url');
    return `${header}.${payload}.mock-sig`;
  }

  sessionPayload(user: MockUser) {
    const token = this.makeJwt(user.id);
    this.tokens.set(token, user.id);
    return {
      access_token: token,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: `refresh-${user.id}`,
      user: {
        id: user.id,
        aud: 'authenticated',
        role: 'authenticated',
        email: user.email,
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: {},
        created_at: '2026-11-01T00:00:00Z',
      },
    };
  }

  userFromAuthHeader(authHeader: string | undefined): MockUser | null {
    if (!authHeader) return null;
    const m = /^Bearer\s+(\S+)$/i.exec(authHeader);
    if (!m) return null;
    const uid = this.tokens.get(m[1]!);
    return uid ? (this.users.get(uid) ?? null) : null;
  }

  issuePkceCode(userId = this.primaryUserId): string {
    const code = `pkce-${Math.random().toString(36).slice(2, 10)}`;
    this.pkceCodes.set(code, { userId, used: false });
    return code;
  }

  private leaderboardFor(hash: string, mode: 'rhythm' | 'performance', limit = 50, offset = 0) {
    const best = new Map<string, StoredRun>();
    for (const r of this.runs) {
      if (r.chartHash !== hash || r.mode !== mode || r.status !== 'verified' || r.speedPct !== 100) continue;
      const cur = best.get(r.userId);
      if (!cur || r.points > cur.points || (r.points === cur.points && r.playedAt < cur.playedAt)) {
        best.set(r.userId, r);
      }
    }
    const sorted = [...best.values()].sort((a, b) => b.points - a.points || a.playedAt.localeCompare(b.playedAt));
    return sorted.slice(offset, offset + Math.min(limit, 100)).map((r, i) => ({
      rank: offset + i + 1,
      user_id: r.userId,
      display_name: this.users.get(r.userId)?.displayName ?? 'Unknown',
      points: r.points,
      score: r.score,
      grade: r.grade,
      accuracy_pct: r.accuracy,
      max_combo: r.maxCombo,
      played_at: r.playedAt,
    }));
  }

  async attach(page: Page) {
    await page.context().route(`${SUPABASE_MOCK_ORIGIN}/**`, async (route) => {
      await this.handle(route);
    });
  }

  private json(route: Route, status: number, body: unknown, extraHeaders: Record<string, string> = {}) {
    return route.fulfill({
      status,
      contentType: 'application/json',
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
        ...extraHeaders,
      },
      body: JSON.stringify(body),
    });
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version, accept-profile, prefer',
        },
      });
    }

    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));

    const path = url.pathname;
    const headers = req.headers();
    const caller = this.userFromAuthHeader(headers.authorization);

    // ---------------------------------------------------------------- Auth
    if (path === '/auth/v1/authorize') {
      const redirectTo = url.searchParams.get('redirect_to') || 'http://127.0.0.1:5174/#/auth/callback';
      const uid = this.nextAuthorizeUserId ?? this.primaryUserId;
      this.nextAuthorizeUserId = null;
      const code = this.issuePkceCode(uid);
      const sep = redirectTo.includes('?') ? '&' : '?';
      // Put query before hash when redirectTo contains # so both web and hash routing work like real Supabase.
      const hashIdx = redirectTo.indexOf('#');
      const target =
        hashIdx >= 0
          ? `${redirectTo.slice(0, hashIdx)}${redirectTo.slice(0, hashIdx).includes('?') ? '&' : '?'}code=${code}${redirectTo.slice(hashIdx)}`
          : `${redirectTo}${sep}code=${code}`;
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><script>window.location.replace(${JSON.stringify(target)});</script>`,
      });
    }

    if (path === '/auth/v1/user' && req.method() === 'GET') {
      if (!caller) return this.json(route, 401, { message: 'invalid JWT' });
      return this.json(route, 200, { id: caller.id, email: caller.email, role: 'authenticated' });
    }

    if (path === '/auth/v1/otp' && req.method() === 'POST') {
      const body = req.postDataJSON() as { email?: string };
      if (this.forceOtpRateLimit) {
        return this.json(route, 429, { code: 'over_email_send_rate_limit', message: 'Email rate limit exceeded' });
      }
      if (body?.email) this.otpRequests.push(body.email);
      return this.json(route, 200, {});
    }

    if (path === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
      const body = req.postDataJSON() as { auth_code?: string };
      const rec = body?.auth_code ? this.pkceCodes.get(body.auth_code) : undefined;
      if (this.forceNextCodeExpired || !rec || rec.used) {
        this.forceNextCodeExpired = false;
        return this.json(route, 400, { error: 'invalid_grant', error_description: 'Invalid or expired auth code' });
      }
      rec.used = true;
      const user = this.users.get(rec.userId)!;
      return this.json(route, 200, this.sessionPayload(user));
    }

    if (path === '/auth/v1/logout' && req.method() === 'POST') {
      const scope = url.searchParams.get('scope') ?? 'global';
      this.signOutCalls.push({ scope });
      const auth = headers.authorization;
      if (auth) this.tokens.delete(auth.replace(/^Bearer\s+/i, ''));
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
    }

    // ---------------------------------------------------------------- PostgREST
    if (path === '/rest/v1/profiles') {
      const acceptSingle = (headers.accept ?? '').includes('application/vnd.pgrst.object+json');
      const eqId = url.searchParams.get('id')?.replace(/^eq\./, '');
      if (req.method() === 'GET') {
        const match = eqId ? this.users.get(eqId) : undefined;
        const rows = match ? [{ display_name: match.displayName, xp: match.xp, level: match.level, steam_id: match.steamId }] : [];
        return this.json(route, 200, acceptSingle ? rows[0] ?? null : rows);
      }
      if (req.method() === 'PATCH') {
        if (!caller || (eqId && caller.id !== eqId)) return this.json(route, 401, { code: '42501', message: 'permission denied' });
        const patch = req.postDataJSON() as { display_name?: string };
        const name = (patch.display_name ?? '').trim();
        if (name.length < 3 || name.length > 24) {
          return this.json(route, 400, { code: '23514', message: 'new row violates check constraint' });
        }
        const conflict = [...this.users.values()].some((u) => u.id !== caller.id && u.displayName.toLowerCase() === name.toLowerCase());
        if (conflict) {
          return this.json(route, 409, { code: '23505', message: 'duplicate key value violates unique constraint' });
        }
        caller.displayName = name;
        const row = { display_name: caller.displayName };
        return this.json(route, 200, acceptSingle ? row : [row]);
      }
    }

    if (path === '/rest/v1/daily_challenges' && req.method() === 'GET') {
      if (this.forceDailyError) {
        return this.json(route, this.forceDailyError, { message: 'mock daily error' });
      }
      const day = url.searchParams.get('day')?.replace(/^eq\./, '');
      if (!this.daily || (day && this.daily.day !== day)) {
        return this.json(route, 200, []);
      }
      return this.json(route, 200, [{ day: this.daily.day, mode: this.daily.mode, charts: { chart_hash: this.daily.chartHash } }]);
    }

    if (path === '/rest/v1/rpc/get_leaderboard' && req.method() === 'POST') {
      const body = req.postDataJSON() as { p_chart_hash: string; p_mode: 'rhythm' | 'performance'; p_limit?: number; p_offset?: number };
      return this.json(route, 200, this.leaderboardFor(body.p_chart_hash, body.p_mode, body.p_limit ?? 50, body.p_offset ?? 0));
    }

    if (path === '/rest/v1/reports' && req.method() === 'POST') {
      if (!caller) return this.json(route, 401, { code: '42501', message: 'permission denied' });
      const body = req.postDataJSON() as Record<string, unknown>;
      this.reports.push(body);
      return this.json(route, 201, null);
    }

    // ---------------------------------------------------------------- Edge Functions
    if (path === '/functions/v1/submit-run' && req.method() === 'POST') {
      this.submitCalls++;
      if (!caller) return this.json(route, 401, { error: { code: 'unauthenticated', message: 'Sign in to do this.' } });
      if (this.forceSubmitError) {
        return this.json(route, this.forceSubmitError, { error: { code: 'internal_error', message: 'Mock server failure' } });
      }
      const parsed = submitRunSchema.safeParse(req.postDataJSON());
      if (!parsed.success) {
        return this.json(route, 400, { error: { code: 'invalid_request', message: 'The request body is not valid.' } });
      }
      const body = parsed.data;
      const existing = this.runs.find((r) => r.userId === caller.id && r.clientRunId === body.clientRunId);
      if (existing) {
        const board = this.leaderboardFor(existing.chartHash, existing.mode, 100, 0);
        const rank = existing.status === 'verified' ? (board.find((b) => b.user_id === caller.id)?.rank ?? null) : null;
        return this.json(route, 200, {
          status: existing.status,
          ...(existing.reason ? { reason: existing.reason } : {}),
          runId: existing.id,
          ...(rank !== null ? { rank } : {}),
          xpGained: 0,
          level: caller.level,
          achievements: [...caller.achievements],
        });
      }
      if ((await chartHash(body.notes, body.hand)) !== body.chartHash) {
        return this.json(route, 400, { error: { code: 'chart_hash_mismatch', message: 'The notes do not match chartHash.' } });
      }
      if (body.scoringVersion !== SCORING_VERSION) {
        return this.json(route, 400, { error: { code: 'unsupported_scoring_version', message: 'Unsupported scoring version.' } });
      }
      const playable: ScoringNote[] = body.notes
        .map((n, i) => ({ n, i }))
        .sort((a, b) => a.n.startMs - b.n.startMs || a.n.pitch - b.n.pitch || a.i - b.i)
        .map(({ n }, id) => ({ id, pitch: n.pitch, startMs: n.startMs, durMs: n.durMs }));
      const { summary, offsetsMs } = rescore(playable, body.log as ReplayLog);

      let status: 'verified' | 'rejected' | 'flagged' = 'verified';
      let reason: string | null = null;
      const sameNum = (a: number, b: number) => Math.abs(a - b) < 1e-6;
      const matches =
        summary.score === body.claimed.score &&
        sameNum(summary.points, body.claimed.points) &&
        sameNum(summary.accuracy, body.claimed.accuracy) &&
        summary.grade === body.claimed.grade &&
        summary.maxCombo === body.claimed.maxCombo &&
        summary.counts.perfect === body.claimed.counts.perfect &&
        summary.counts.great === body.claimed.counts.great &&
        summary.counts.good === body.claimed.counts.good &&
        summary.counts.miss === body.claimed.counts.miss;

      if (body.log.controls.length > 0) {
        status = 'rejected';
        reason = 'controls_not_allowed';
      } else if (!matches) {
        status = 'rejected';
        reason = 'score_mismatch';
      } else if (looksInhuman(timingStats(offsetsMs))) {
        status = 'flagged';
        reason = 'inhuman_timing';
      }

      const runId = crypto.randomUUID();
      const verifiedMine = this.runs.filter((r) => r.userId === caller.id && r.status === 'verified');
      const bestOnChart = verifiedMine.filter((r) => r.chartHash === body.chartHash && r.mode === body.mode).reduce<number | null>((m, r) => (m === null || r.score > m ? r.score : m), null);
      const priorClear = verifiedMine.some((r) => r.chartHash === body.chartHash);
      const distinctCharts = new Set(verifiedMine.map((r) => r.chartHash)).size;
      const isDaily = !!this.daily && this.daily.day === body.playedAt.slice(0, 10) && this.daily.chartHash === body.chartHash && this.daily.mode === body.mode;

      this.runs.push({
        id: runId,
        userId: caller.id,
        chartHash: body.chartHash,
        clientRunId: body.clientRunId,
        mode: body.mode,
        speedPct: body.speedPct,
        score: summary.score,
        points: Math.round(summary.points),
        accuracy: summary.accuracy,
        grade: summary.grade,
        maxCombo: summary.maxCombo,
        status,
        reason,
        playedAt: body.playedAt,
      });

      let xpGained = 0;
      let unlockedNow: string[] = [];
      if (status === 'verified') {
        const cat = CATALOGUE.find((c) => c.chart_hash === body.chartHash);
        const facts = { mode: body.mode, hand: body.hand, score: summary.score, grade: summary.grade, maxCombo: summary.maxCombo, counts: summary.counts };
        const ctx = { best_score: bestOnChart, prior_clear: priorClear, distinct_charts: distinctCharts, is_daily: isDaily };
        xpGained = xpForRun(facts, ctx, cat?.difficulty ?? null);
        caller.xp += xpGained;
        caller.level = levelForXp(caller.xp).level;
        unlockedNow = achievementsFor(facts, ctx).filter((k) => !caller.achievements.has(k));
        for (const k of unlockedNow) caller.achievements.add(k);
      }
      const board = this.leaderboardFor(body.chartHash, body.mode, 100, 0);
      const rank = status === 'verified' ? (board.find((b) => b.user_id === caller.id)?.rank ?? null) : null;
      return this.json(route, 200, {
        status,
        ...(reason ? { reason } : {}),
        runId,
        ...(rank !== null ? { rank } : {}),
        xpGained,
        level: caller.level,
        achievements: unlockedNow,
      });
    }

    if (path === '/functions/v1/delete-account' && req.method() === 'POST') {
      if (!caller) return this.json(route, 401, { error: { code: 'unauthenticated', message: 'Sign in first.' } });
      this.users.delete(caller.id);
      this.runs = this.runs.filter((r) => r.userId !== caller.id);
      const auth = headers.authorization;
      if (auth) this.tokens.delete(auth.replace(/^Bearer\s+/i, ''));
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
    }

    return this.json(route, 404, { error: { code: 'not_found', message: `Unhandled mock endpoint: ${path}` } });
  }
}

export async function signInViaCallback(page: Page, supabase: MockSupabaseServer, userId = supabase.primaryUserId): Promise<void> {
  supabase.nextAuthorizeUserId = userId;
  await page.goto('/#/account');
  await page.getByRole('button', { name: /sign in with discord/i }).click();
  await expect(page.getByRole('heading', { name: /your account/i })).toBeVisible();
}

export async function checkA11y(page: Page, opts: { disableRules?: string[] } = {}): Promise<void> {
  await page.waitForFunction(() => document.querySelectorAll('[aria-busy="true"]').length === 0);
  const modalHidingMain = await page.evaluate(() => {
    const main = document.querySelector('main');
    return !!main && !!main.closest('[aria-hidden="true"], [inert]') && !!document.querySelector('[role="dialog"]');
  });
  const disabled = [...(opts.disableRules ?? []), ...(modalHidingMain ? ['landmark-one-main', 'page-has-heading-one'] : [])];
  let builder = new AxeBuilder({ page });
  if (disabled.length) builder = builder.disableRules(disabled);
  const results = await builder.analyze();
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
}

export function gunzipPayload(buf: Uint8Array): unknown {
  return JSON.parse(gunzipSync(buf).toString('utf8'));
}

export const test = base.extend<{ supabase: MockSupabaseServer }>({
  supabase: async ({ page }, use) => {
    const server = new MockSupabaseServer();
    await server.attach(page);

    const unexpectedErrors: string[] = [];
    const monitor = (p: Page) => {
      p.on('pageerror', (err) => unexpectedErrors.push(`pageerror: ${err.message}`));
      p.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        if (server.allowOfflineErrors && /ERR_INTERNET_DISCONNECTED/.test(text)) return;
        const statusMatch = /the server responded with a status of (\d{3})/.exec(text);
        if (statusMatch && server.allowedHttpErrorStatuses.has(Number(statusMatch[1]))) return;
        unexpectedErrors.push(`console error: ${text}`);
      });
      p.on('response', (res) => {
        if (res.status() >= 500 && !server.allowedHttpErrorStatuses.has(res.status())) {
          unexpectedErrors.push(`${res.status()} on ${res.url()}`);
        }
      });
    };
    monitor(page);
    page.context().on('page', monitor);

    await use(server);
    expect(unexpectedErrors).toEqual([]);
  },
});

export { expect };
