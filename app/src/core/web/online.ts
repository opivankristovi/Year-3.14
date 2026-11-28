/**
 * Core.online: the account, leaderboards, the daily challenge and the upload outbox, over Supabase.
 * Server side: the README (Online features) and supabase/. Everything here works (as "off") when the build has no Supabase keys.
 *
 * `createOnline` takes every impure thing as an argument so the rules can be tested with a fake client; the bottom of the
 * file wires the real ones.
 */
import type { ChartNote, Core, DailyChallenge, Grade, LeaderboardEntry, Mode, OnlineAccount, OnlineEvent, OutboxStatus, ReportReason, SessionResult, SyncSummary } from '../types';
import type { ReplayLog } from './scoring';
import { chartIndexApi, recentSessions } from './chartIndex';
import { buildSubmitBody, createOutbox, idbOutboxStore, idbRunSink, type Outbox, type OutboxStore, type RunSink } from './outbox';
import { OnlineError } from './onlineError';
import { platform } from '../platform';
import { DESKTOP_REDIRECT } from '../platform/deeplink';
import { setOnlineIdentity } from './player';
import { getClient, type ApiError, type AuthSession, type SupabaseLike } from './supabase';

export const SYNC_INTERVAL_MS = 60_000;
export const NAME_MIN = 3;
export const NAME_MAX = 24;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REPORT_REASONS = new Set<string>(['cheating', 'offensive_name', 'other']);

export interface OnlineDeps {
  client(): SupabaseLike | null;
  isOnline(): boolean;
  now(): number;
  store: OutboxStore;
  sink: RunSink;
  /** The URL the sign-in providers send the browser back to (the `#/auth/callback` route). */
  redirectUrl(): string;
  /** Desktop only: true when the provider page must open in the system browser instead of this window. */
  externalAuth?(): boolean;
  /** Opens an https link in the system browser (desktop). */
  openExternal?(url: string): Promise<void>;
  /** Removes `?code=` from the address bar after a sign-in finished. */
  clearCallbackUrl(): void;
  /** Local song id for a chart hash, or null when this device does not have the chart. */
  songIdForHash(hash: string): Promise<string | null>;
  /** Best completed local run of this chart/mode since `sinceMs`. */
  bestSince(hash: string, mode: Mode, sinceMs: number): Promise<{ score: number; grade: Grade } | null>;
  /** Tells the player module who is signed in. */
  setIdentity(a: { displayName: string } | null): void;
}

const isNetworkError = (e: { message?: string; name?: string; status?: number } | null | undefined) =>
  !!e && (e.status === 0 || /fetch|network|failed to load|timeout/i.test(`${e.name ?? ''} ${e.message ?? ''}`));

function unwrap<T>(res: { data: T; error: ApiError | null }, isOnline: () => boolean): T {
  if (!res.error) return res.data;
  if (!isOnline() || isNetworkError(res.error)) throw new OnlineError('offline', 'The online service could not be reached.');
  throw new OnlineError('unknown', 'The online service returned an error. Try again in a moment.');
}

interface ProfileRow {
  display_name: string;
  xp: number | string;
  level: number | string;
  steam_id: string | null;
}

interface BoardRow {
  rank: number | string;
  user_id: string;
  display_name: string;
  points: number | string;
  score: number | string;
  grade: Grade;
  accuracy_pct: number | string;
  max_combo: number | string;
  played_at: string;
}

export function createOnline(deps: OnlineDeps) {
  const listeners = new Set<(e: OnlineEvent) => void>();
  const emit = (e: OnlineEvent) => listeners.forEach((l) => {
    try {
      l(e);
    } catch (err) {
      console.error(err);
    }
  });

  let current: OnlineAccount | null = null;
  const setAccount = (a: OnlineAccount | null) => {
    current = a;
    deps.setIdentity(a ? { displayName: a.displayName } : null);
    emit({ type: 'account', account: a });
  };

  const configured = () => deps.client() !== null;
  const available = () => configured() && deps.isOnline();

  const requireClient = (): SupabaseLike => {
    const c = deps.client();
    if (!c) throw new OnlineError('not_configured', 'Online features are not set up in this build.');
    return c;
  };
  const requireOnline = (): SupabaseLike => {
    const c = requireClient();
    if (!deps.isOnline()) throw new OnlineError('offline', 'You are offline. Connect to the internet and try again.');
    return c;
  };
  const sessionOf = async (c: SupabaseLike): Promise<AuthSession | null> => {
    try {
      return (await c.auth.getSession()).data.session;
    } catch {
      return null;
    }
  };

  const outbox: Outbox = createOutbox({
    store: deps.store,
    sink: deps.sink,
    client: deps.client,
    signedIn: async () => {
      const c = deps.client();
      return !!c && !!(await sessionOf(c));
    },
    isOnline: deps.isOnline,
    now: deps.now,
    onChange: (status: OutboxStatus) => emit({ type: 'outbox', status }),
  });

  async function loadAccount(): Promise<OnlineAccount | null> {
    const c = deps.client();
    if (!c) return null;
    const session = await sessionOf(c);
    if (!session) return null;
    const fallback: OnlineAccount = current?.userId === session.user.id ? current : { userId: session.user.id, displayName: 'Player', level: 1, xp: 0, steamLinked: false, email: session.user.email ?? null };
    try {
      const res = await c.from('profiles').select('display_name, xp, level, steam_id').eq('id', session.user.id).maybeSingle();
      if (res.error || !res.data) return fallback; // offline or profile not created yet: keep what we knew
      const p = res.data as ProfileRow;
      return { userId: session.user.id, displayName: p.display_name, level: Number(p.level), xp: Number(p.xp), steamLinked: !!p.steam_id, email: session.user.email ?? null };
    } catch {
      return fallback;
    }
  }

  async function refreshAccount(): Promise<OnlineAccount | null> {
    const a = await loadAccount();
    setAccount(a);
    return a;
  }

  const callbacks = new Map<string, Promise<OnlineAccount>>();

  const api: Core['online'] & { enqueueRun: typeof enqueueRun; start(): () => void } = {
    available,
    configured,

    async leaderboard(chartHash, mode) {
      const c = requireOnline();
      const me = (await sessionOf(c))?.user.id ?? null;
      const page = async (offset: number) =>
        unwrap(await c.rpc('get_leaderboard', { p_chart_hash: chartHash, p_mode: mode, p_limit: 50, p_offset: offset }), deps.isOnline) as BoardRow[] | null;
      const toEntry = (r: BoardRow): LeaderboardEntry => ({
        rank: Number(r.rank),
        displayName: r.display_name,
        grade: r.grade,
        points: Number(r.points),
        accuracy: Number(r.accuracy_pct),
        maxCombo: Number(r.max_combo),
        playedAt: Date.parse(r.played_at),
        isMe: !!me && r.user_id === me,
      });
      const rows = ((await page(0)) ?? []).map(toEntry);
      // Not in the top 50? Look one page further (the server serves 100 at most) so a rank of 51-100 can be pinned.
      if (me && rows.length >= 50 && !rows.some((r) => r.isMe)) {
        const mine = ((await page(50)) ?? []).map(toEntry).find((r) => r.isMe);
        if (mine) rows.push(mine);
      }
      return rows;
    },

    async daily() {
      const c = requireOnline();
      const day = new Date(deps.now()).toISOString().slice(0, 10);
      const res = await c.from('daily_challenges').select('day, mode, charts(chart_hash)').eq('day', day).maybeSingle();
      const row = unwrap(res, deps.isOnline) as { day: string; mode: 'rhythm' | 'performance'; charts: { chart_hash: string } | { chart_hash: string }[] | null } | null;
      if (!row) return null;
      const chart = Array.isArray(row.charts) ? row.charts[0] : row.charts;
      if (!chart) return null;
      const start = Date.parse(`${row.day}T00:00:00Z`);
      const challenge: DailyChallenge = {
        day: row.day,
        chartHash: chart.chart_hash,
        mode: row.mode,
        songId: (await deps.songIdForHash(chart.chart_hash)) ?? '',
        resetsAt: start + 24 * 60 * 60 * 1000,
        bestToday: await deps.bestSince(chart.chart_hash, row.mode, start),
      };
      return challenge;
    },

    async account() {
      if (!configured()) return null;
      return current ?? (await refreshAccount());
    },

    async signInWithDiscord() {
      const c = requireOnline();
      // Desktop: the provider page opens in the system browser and comes back through the year314:// link, so the app's own window never navigates away.
      const external = !!deps.openExternal && !!deps.externalAuth?.();
      const { data, error } = await c.auth.signInWithOAuth({
        provider: 'discord',
        options: { redirectTo: deps.redirectUrl(), scopes: 'identify email', ...(external ? { skipBrowserRedirect: true } : {}) },
      });
      if (error) throw new OnlineError(isNetworkError(error) ? 'offline' : 'unknown', 'Could not start the Discord sign-in. Try again.');
      if (external) {
        const url = data?.url;
        if (!url) throw new OnlineError('unknown', 'Could not start the Discord sign-in. Try again.');
        try {
          await deps.openExternal!(url);
        } catch {
          throw new OnlineError('unknown', 'Could not open your browser for the sign-in. Try again.');
        }
      }
    },

    async signInWithEmail(email) {
      const address = email.trim();
      if (!EMAIL_RE.test(address)) throw new OnlineError('invalid_email', 'Enter a full email address, like name@example.com.');
      const c = requireOnline();
      const { error } = await c.auth.signInWithOtp({ email: address, options: { emailRedirectTo: deps.redirectUrl() } });
      if (error) {
        if (error.status === 429 || /rate limit|too many|seconds/i.test(error.message)) throw new OnlineError('rate_limited', 'Too many emails requested. Wait a few minutes, then try again.');
        if (isNetworkError(error)) throw new OnlineError('offline', 'The online service could not be reached.');
        throw new OnlineError('unknown', 'The email could not be sent. Check the address and try again.');
      }
      return { sent: true as const };
    },

    completeAuth(callbackUrl) {
      let url: URL;
      try {
        url = new URL(callbackUrl);
      } catch {
        return Promise.reject(new OnlineError('auth_failed', 'This sign-in link is not valid.'));
      }
      // The code arrives in the real query string (the provider appends it before the "#"), or inside the hash for a deep link.
      const hashQuery = new URLSearchParams(url.hash.includes('?') ? url.hash.slice(url.hash.indexOf('?') + 1) : '');
      const get = (k: string) => url.searchParams.get(k) ?? hashQuery.get(k);
      const code = get('code');
      const problem = get('error_description') ?? get('error');
      const key = code ?? `err:${problem ?? ''}`;
      const existing = callbacks.get(key);
      if (existing) return existing; // React may run the route's effect twice; the code can be used only once
      const p = (async () => {
        const c = requireClient();
        if (problem) throw new OnlineError('auth_failed', 'The sign-in was cancelled or not allowed. Try again.');
        if (!code) {
          const a = await refreshAccount();
          if (a) return a; // already signed in
          throw new OnlineError('auth_failed', 'This sign-in link is not valid. Request a new one.');
        }
        const { error } = await c.auth.exchangeCodeForSession(code);
        if (error) {
          if (isNetworkError(error)) throw new OnlineError('offline', 'You are offline. Open the link again when you are connected.');
          throw new OnlineError('auth_failed', 'This sign-in link has expired or was already used. Request a new one.');
        }
        deps.clearCallbackUrl();
        const a = await refreshAccount();
        if (!a) throw new OnlineError('auth_failed', 'Signed in, but the account could not be loaded. Try again.');
        void outbox.sync();
        return a;
      })();
      callbacks.set(key, p);
      return p;
    },

    async signOut(everywhere) {
      const c = requireClient();
      const { error } = await c.auth.signOut({ scope: everywhere ? 'global' : 'local' });
      if (error && everywhere) {
        // Offline: at least end this device's session.
        await c.auth.signOut({ scope: 'local' });
        setAccount(null);
        throw new OnlineError('sign_out_partial', 'Signed out on this device. Other devices could not be reached, so try "Sign out everywhere" again when you are online.');
      }
      setAccount(null);
    },

    async rename(name) {
      const next = name.trim();
      if (next.length < NAME_MIN || next.length > NAME_MAX) throw new OnlineError('invalid_name', `Names are ${NAME_MIN} to ${NAME_MAX} characters.`);
      const c = requireOnline();
      const session = await sessionOf(c);
      if (!session) throw new OnlineError('signed_out', 'Sign in to change your name.');
      const res = await c.from('profiles').update({ display_name: next }).eq('id', session.user.id).select('display_name').single();
      if (res.error) {
        if (res.error.code === '23505' || /duplicate|unique|already/i.test(res.error.message)) throw new OnlineError('name_taken', 'That name is taken. Try another.');
        if (res.error.code === '23514' || /check constraint/i.test(res.error.message)) throw new OnlineError('invalid_name', `Names are ${NAME_MIN} to ${NAME_MAX} characters.`);
        if (isNetworkError(res.error)) throw new OnlineError('offline', 'The online service could not be reached.');
        throw new OnlineError('unknown', 'The name could not be saved. Try again.');
      }
      const a = await refreshAccount();
      if (!a) throw new OnlineError('signed_out', 'Sign in to change your name.');
      return a;
    },

    async deleteAccount() {
      const c = requireOnline();
      if (!(await sessionOf(c))) throw new OnlineError('signed_out', 'Sign in first.');
      const res = await c.functions.invoke('delete-account', { body: { confirm: 'DELETE' } });
      if (res.error) {
        if (!deps.isOnline() || isNetworkError(res.error) || !(res.error as { context?: unknown }).context) throw new OnlineError('offline', 'The online service could not be reached. Nothing was deleted.');
        throw new OnlineError('unknown', 'The account could not be deleted. Nothing was changed. Try again in a moment.');
      }
      await c.auth.signOut({ scope: 'local' }).catch(() => undefined);
      await outbox.purge(); // those runs belonged to the deleted account; they stay on this device as local runs
      setAccount(null);
    },

    async report(args: { targetUserId?: string; targetRunId?: string; reason: ReportReason; note?: string }) {
      const targetUserId = args.targetUserId?.trim() ?? '';
      const targetRunId = args.targetRunId?.trim() ?? '';
      const note = args.note?.trim() ?? '';
      if ((!targetUserId && !targetRunId) || !REPORT_REASONS.has(args.reason) || note.length > 500) {
        throw new OnlineError('invalid_report', 'Choose what to report and keep any note under 500 characters.');
      }
      const c = requireOnline();
      const session = await sessionOf(c);
      if (!session) throw new OnlineError('signed_out', 'Sign in to send a report.');
      const res = await c.from('reports').insert({
        reporter_id: session.user.id,
        target_user_id: targetUserId || null,
        target_run_id: targetRunId || null,
        reason: args.reason,
        note: note || null,
      });
      unwrap(res, deps.isOnline);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    outbox: () => outbox.status(),
    sync: (opts) => outbox.sync(opts) as Promise<SyncSummary>,

    enqueueRun,

    /** Starts the background work: auth events, a sync every 60 s, a sync when the network comes back. Returns stop. */
    start() {
      const c = deps.client();
      if (!c) return () => undefined;
      void refreshAccount().then((a) => {
        if (!a) return;
        void outbox.sync();
      });
      const { data } = c.auth.onAuthStateChange((event) => {
        // Not awaited here: supabase-js asks callbacks not to call back into the client synchronously.
        setTimeout(() => {
          if (event === 'SIGNED_OUT') {
            setAccount(null);
          } else if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
            void refreshAccount().then((a) => {
              if (!a) return;
              void outbox.sync();
            });
          }
        }, 0);
      });
      const timer = setInterval(() => void outbox.sync(), SYNC_INTERVAL_MS);
      const onNet = () => void outbox.sync();
      if (typeof window !== 'undefined') window.addEventListener('online', onNet);
      return () => {
        data.subscription.unsubscribe();
        clearInterval(timer);
        if (typeof window !== 'undefined') window.removeEventListener('online', onNet);
      };
    },
  };

  /** Called at the end of a run: queues it if it counts, then tries to send. Returns true when the run was queued. */
  async function enqueueRun(args: { result: SessionResult; log: ReplayLog; playable: readonly Pick<ChartNote, 'pitch' | 'startMs' | 'durMs'>[]; playedAt: number }): Promise<boolean> {
    if (!configured()) return false;
    const body = buildSubmitBody(args);
    if (!body) return false;
    await outbox.enqueue(body);
    void outbox.sync();
    return true;
  }

  return api;
}

/* ------------------------------------------------------------------ the real wiring */

const real = createOnline({
  client: getClient,
  isOnline: () => typeof navigator === 'undefined' || navigator.onLine,
  now: () => Date.now(),
  store: idbOutboxStore,
  sink: idbRunSink,
  redirectUrl: () => (platform.isDesktop ? DESKTOP_REDIRECT : `${window.location.origin}${window.location.pathname}#/auth/callback`),
  externalAuth: () => platform.isDesktop,
  openExternal: (url) => platform.openExternal(url),
  clearCallbackUrl: () => window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`),
  songIdForHash: async (hash) => (await chartIndexApi.songByChartHash(hash))?.song.id ?? null,
  bestSince: async (hash, mode, sinceMs) => {
    const runs = (await recentSessions(200)).filter((r) => r.chartHash === hash && r.mode === mode && r.completed && r.playedAt >= sinceMs);
    const best = runs.reduce<(typeof runs)[number] | null>((b, r) => (!b || r.score > b.score ? r : b), null);
    return best ? { score: best.score, grade: best.grade } : null;
  },
  setIdentity: setOnlineIdentity,
});

export const onlineApi: Core['online'] = real;
/** Queues a finished run for upload when it is eligible (see outbox.ts). */
export const enqueueRun = real.enqueueRun;
/** Starts the background sync; call once at startup. */
export const startOnline = real.start;
