import { describe, expect, it, vi } from 'vitest';
import type { OnlineEvent, SessionResult } from '../types';
import { FakeClient, MemoryStore, RecordingSink } from './fakes';
import { createOnline } from './online';
import { OnlineError } from './onlineError';
import type { ReplayLog } from './scoring';

const log = { chartHash: 'h', mode: 'performance', hand: 'both', speedPct: 100, latencyOffsetMs: 0, scoringVersion: 1, events: [], controls: [] } as ReplayLog;
const HASH = 'b'.repeat(64);

const run = (over: Partial<SessionResult> = {}): SessionResult => ({
  sessionId: 'run-1', songId: 's', chartHash: HASH, mode: 'performance', hand: 'both', speedPct: 100, completed: true, score: 80, points: 9000,
  accuracy: 90, grade: 'B', maxCombo: 10, counts: { perfect: 1, great: 1, good: 1, miss: 0 }, wrongNotes: 0, newBest: false, previousBest: null,
  xpGained: 0, levelBefore: 1, levelAfter: 1, achievements: [], ranked: true, uploadState: 'local', ...over,
});

function setup(opts: { configured?: boolean } = {}) {
  const client = new FakeClient();
  const store = new MemoryStore();
  const sink = new RecordingSink();
  const net = { online: true, t: Date.UTC(2026, 5, 10, 12, 0, 0) };
  const identity: ({ displayName: string } | null)[] = [];
  let cleared = 0;
  const online = createOnline({
    client: () => (opts.configured === false ? null : client),
    isOnline: () => net.online,
    now: () => net.t,
    store,
    sink,
    redirectUrl: () => 'http://localhost:5173/#/auth/callback',
    clearCallbackUrl: () => void cleared++,
    songIdForHash: async (h) => (h === HASH ? 'ks-ode' : null),
    bestSince: async () => ({ score: 77, grade: 'B' }),
    setIdentity: (a) => void identity.push(a),
  });
  return { client, store, sink, net, identity, online, cleared: () => cleared };
}

const profile = { display_name: 'Ada', xp: 250, level: 3, steam_id: null };

describe('not configured', () => {
  it('reports off, has no account and refuses to queue', async () => {
    const { online } = setup({ configured: false });
    expect(online.configured()).toBe(false);
    expect(online.available()).toBe(false);
    expect(await online.account()).toBeNull();
    expect(await online.enqueueRun({ result: run(), log, playable: [{ pitch: 60, startMs: 0, durMs: 10 }], playedAt: 0 })).toBe(false);
    await expect(online.leaderboard(HASH, 'rhythm')).rejects.toMatchObject({ code: 'not_configured' });
    await expect(online.signInWithEmail('a@b.co')).rejects.toMatchObject({ code: 'not_configured' });
  });
});

describe('available()', () => {
  it('is configured and the network is up', () => {
    const { online, net } = setup();
    expect(online.available()).toBe(true);
    net.online = false;
    expect(online.available()).toBe(false);
    expect(online.configured()).toBe(true);
  });
});

describe('queueing rules through enqueueRun', () => {
  const playable = [{ pitch: 60, startMs: 0, durMs: 100 }];
  it('queues a ranked completed run and tries to send it', async () => {
    const { online, store, client } = setup();
    client.session = { user: { id: 'u1' } };
    client.replies.set('submit-run', { data: { status: 'verified', rank: 1 } });
    expect(await online.enqueueRun({ result: run(), log, playable, playedAt: 0 })).toBe(true);
    await vi.waitFor(() => expect(client.invokes).toHaveLength(1));
    await vi.waitFor(() => expect(store.rows.size).toBe(0));
  });
  it('keeps a run queued while signed out (it is sent after sign-in)', async () => {
    const { online, store, client } = setup();
    expect(await online.enqueueRun({ result: run(), log, playable, playedAt: 0 })).toBe(true);
    await online.sync();
    expect(client.invokes).toHaveLength(0);
    expect(store.rows.size).toBe(1);
    expect((await online.outbox()).queued).toBe(1);
  });
  it('does not queue practice, partial, slowed or unranked runs', async () => {
    const { online, store } = setup();
    for (const r of [run({ mode: 'melody', ranked: false }), run({ completed: false }), run({ speedPct: 75 }), run({ ranked: false }), run({ hand: 'watch' })]) {
      expect(await online.enqueueRun({ result: r, log, playable, playedAt: 0 })).toBe(false);
    }
    expect(store.rows.size).toBe(0);
  });
});

describe('account', () => {
  it('is null when signed out and maps the profile when signed in', async () => {
    const { online, client, identity } = setup();
    expect(await online.account()).toBeNull();
    client.session = { user: { id: 'u1', email: 'ada@example.com' } };
    client.tables.set('profiles', { select: { data: profile, error: null } });
    expect(await online.account()).toEqual({ userId: 'u1', displayName: 'Ada', level: 3, xp: 250, steamLinked: false, email: 'ada@example.com' });
    expect(identity.at(-1)).toEqual({ displayName: 'Ada' });
  });

  it('sign out clears the account, tells listeners and the player, and keeps queued runs', async () => {
    const { online, client, identity, store } = setup();
    client.session = { user: { id: 'u1', email: 'a@b.co' } };
    client.tables.set('profiles', { select: { data: profile, error: null } });
    await online.account();
    await online.enqueueRun({ result: run(), log, playable: [{ pitch: 60, startMs: 0, durMs: 1 }], playedAt: 0 });
    const seen: OnlineEvent[] = [];
    online.subscribe((e) => seen.push(e));
    await online.signOut(false);
    expect(client.signOutScopes).toEqual(['local']);
    expect(await online.account()).toBeNull();
    expect(seen).toContainEqual({ type: 'account', account: null });
    expect(identity.at(-1)).toBeNull();
    expect(store.rows.size).toBe(1);
  });

  it('"everywhere" signs out globally; if the server cannot be reached the device is still signed out', async () => {
    const { online, client } = setup();
    client.session = { user: { id: 'u1' } };
    await online.signOut(true);
    expect(client.signOutScopes).toEqual(['global']);

    client.session = { user: { id: 'u1' } };
    client.signOutError = { message: 'fetch failed' };
    client.signOutScopes = [];
    await expect(online.signOut(true)).rejects.toMatchObject({ code: 'sign_out_partial' });
    expect(client.signOutScopes).toEqual(['global', 'local']);
    expect(client.session).toBeNull();
    expect(await online.account()).toBeNull();
  });

  it('delete account calls the function with the confirmation, signs out and drops the queue', async () => {
    const { online, client, store, sink } = setup();
    client.session = { user: { id: 'u1' } };
    client.replies.set('delete-account', { data: null });
    client.replies.set('submit-run', 'network');
    await online.enqueueRun({ result: run(), log, playable: [{ pitch: 60, startMs: 0, durMs: 1 }], playedAt: 0 });
    await online.deleteAccount();
    expect(client.invokes.find((i) => i.name === 'delete-account')!.body).toEqual({ confirm: 'DELETE' });
    expect(client.session).toBeNull();
    expect(store.rows.size).toBe(0);
    expect(sink.last('run-1')!.state).toBe('local');
  });
});

describe('sign-in', () => {
  it('validates the email, reports rate limits, and says sent', async () => {
    const { online, client } = setup();
    await expect(online.signInWithEmail('nope')).rejects.toMatchObject({ code: 'invalid_email' });
    client.otpError = { message: 'email rate limit exceeded', status: 429 };
    await expect(online.signInWithEmail('a@b.co')).rejects.toMatchObject({ code: 'rate_limited' });
    client.otpError = null;
    expect(await online.signInWithEmail(' a@b.co ')).toEqual({ sent: true });
  });

  it('is refused while offline', async () => {
    const { online, net } = setup();
    net.online = false;
    await expect(online.signInWithEmail('a@b.co')).rejects.toMatchObject({ code: 'offline' });
    await expect(online.signInWithDiscord()).rejects.toBeInstanceOf(OnlineError);
  });

  it('Discord asks for identify + email and returns to the callback route', async () => {
    const { online, client } = setup();
    await online.signInWithDiscord();
    expect(client.oauthCalls[0]).toEqual({ provider: 'discord', options: { redirectTo: 'http://localhost:5173/#/auth/callback', scopes: 'identify email' } });
  });

  it('completes PKCE once even if the callback route runs twice', async () => {
    const { online, client, cleared } = setup();
    client.tables.set('profiles', { select: { data: profile, error: null } });
    const url = 'http://localhost:5173/?code=abc123#/auth/callback';
    const [a, b] = await Promise.all([online.completeAuth(url), online.completeAuth(url)]);
    expect(client.exchanged).toEqual(['abc123']);
    expect(a.displayName).toBe('Ada');
    expect(b).toEqual(a);
    expect(cleared()).toBe(1);
  });

  it('also reads a code that sits inside the hash (deep link)', async () => {
    const { online, client } = setup();
    client.tables.set('profiles', { select: { data: profile, error: null } });
    await online.completeAuth('year314://x#/auth/callback?code=zzz');
    expect(client.exchanged).toEqual(['zzz']);
  });

  it('reports a used, expired or denied link as auth_failed', async () => {
    const { online, client } = setup();
    client.exchangeError = { message: 'invalid flow state' };
    await expect(online.completeAuth('http://localhost:5173/?code=old#/auth/callback')).rejects.toMatchObject({ code: 'auth_failed' });
    await expect(online.completeAuth('http://localhost:5173/?error=access_denied&error_description=denied#/auth/callback')).rejects.toMatchObject({ code: 'auth_failed' });
    await expect(online.completeAuth('http://localhost:5173/#/auth/callback')).rejects.toMatchObject({ code: 'auth_failed' });
  });
});

describe('rename', () => {
  it('checks the length, maps a duplicate to name_taken and returns the saved name', async () => {
    const { online, client } = setup();
    client.session = { user: { id: 'u1' } };
    await expect(online.rename('ab')).rejects.toMatchObject({ code: 'invalid_name' });
    await expect(online.rename('x'.repeat(25))).rejects.toMatchObject({ code: 'invalid_name' });
    client.tables.set('profiles', { update: { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } } });
    await expect(online.rename('Ada')).rejects.toMatchObject({ code: 'name_taken' });
    client.tables.set('profiles', { update: { data: { display_name: 'Grace' }, error: null }, select: { data: { ...profile, display_name: 'Grace' }, error: null } });
    expect((await online.rename('  Grace ')).displayName).toBe('Grace');
    expect(client.updates.at(-1)).toEqual({ table: 'profiles', values: { display_name: 'Grace' } });
  });
});

describe('leaderboard and daily', () => {
  const row = (rank: number, id: string, name: string) => ({ rank, user_id: id, display_name: name, points: 1000 - rank, score: 90, grade: 'A', accuracy_pct: '95.50', max_combo: 30, played_at: '2026-06-09T10:00:00Z' });

  it('maps rows (numeric strings included) and flags your own', async () => {
    const { online, client } = setup();
    client.session = { user: { id: 'me' } };
    client.rpcReplies.set('get_leaderboard', (a) => {
      expect(a).toMatchObject({ p_chart_hash: HASH, p_mode: 'rhythm', p_limit: 50, p_offset: 0 });
      return { data: [row(1, 'x', 'Zed'), row(2, 'me', 'Me')], error: null };
    });
    const rows = await online.leaderboard(HASH, 'rhythm');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ rank: 1, displayName: 'Zed', grade: 'A', points: 999, accuracy: 95.5, maxCombo: 30, isMe: false });
    expect(rows[1]!.isMe).toBe(true);
  });

  it('pins your row when you rank 51-100', async () => {
    const { online, client } = setup();
    client.session = { user: { id: 'me' } };
    client.rpcReplies.set('get_leaderboard', (a) =>
      a.p_offset === 0
        ? { data: Array.from({ length: 50 }, (_, i) => row(i + 1, `u${i}`, `P${i}`)), error: null }
        : { data: [row(51, 'other', 'O'), row(52, 'me', 'Me')], error: null },
    );
    const rows = await online.leaderboard(HASH, 'performance');
    expect(rows).toHaveLength(51);
    expect(rows.at(-1)).toMatchObject({ rank: 52, isMe: true });
  });

  it('says offline when the network is down or the request fails', async () => {
    const { online, client, net } = setup();
    net.online = false;
    await expect(online.leaderboard(HASH, 'rhythm')).rejects.toMatchObject({ code: 'offline' });
    net.online = true;
    client.rpcReplies.set('get_leaderboard', () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } }));
    await expect(online.leaderboard(HASH, 'rhythm')).rejects.toMatchObject({ code: 'offline' });
  });

  it('daily: today, the local song for its chart, the reset time and the local best', async () => {
    const { online, client } = setup();
    client.tables.set('daily_challenges', { select: { data: { day: '2026-06-10', mode: 'performance', charts: { chart_hash: HASH } }, error: null } });
    const d = (await online.daily())!;
    expect(d).toMatchObject({ day: '2026-06-10', chartHash: HASH, mode: 'performance', songId: 'ks-ode', bestToday: { score: 77, grade: 'B' } });
    expect(d.resetsAt).toBe(Date.UTC(2026, 5, 11));
  });

  it('daily: null when the server has no challenge yet; songId is empty when the chart is not on this device', async () => {
    const { online, client } = setup();
    expect(await online.daily()).toBeNull();
    client.tables.set('daily_challenges', { select: { data: { day: '2026-06-10', mode: 'performance', charts: [{ chart_hash: 'c'.repeat(64) }] }, error: null } });
    expect((await online.daily())!.songId).toBe('');
  });
});

describe('report', () => {
  it('requires a valid target/note and a signed-in user, then inserts a report row', async () => {
    const { online, client } = setup();
    await expect(online.report({ reason: 'cheating' })).rejects.toMatchObject({ code: 'invalid_report' });
    await expect(online.report({ targetUserId: 'u2', reason: 'other', note: 'x'.repeat(501) })).rejects.toMatchObject({ code: 'invalid_report' });
    await expect(online.report({ targetUserId: 'u2', reason: 'cheating' })).rejects.toMatchObject({ code: 'signed_out' });

    client.session = { user: { id: 'u1' } };
    await online.report({ targetUserId: 'u2', targetRunId: 'run-9', reason: 'cheating', note: '  suspicious timing  ' });
    expect(client.inserts).toEqual([
      {
        table: 'reports',
        values: {
          reporter_id: 'u1',
          target_user_id: 'u2',
          target_run_id: 'run-9',
          reason: 'cheating',
          note: 'suspicious timing',
        },
      },
    ]);
  });
});
