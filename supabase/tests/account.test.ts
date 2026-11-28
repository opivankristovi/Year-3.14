import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../functions/_shared/db.ts';
import { cleanupReplaysHandler, type ReplayObject } from '../functions/cleanup-replays/handler.ts';
import { deleteAccountHandler, type AccountStore } from '../functions/delete-account/handler.ts';
import { STEAM_AUTH_URL, steamLinkHandler } from '../functions/steam-link/handler.ts';
import { FakeRateLimit, FakeReplayRefs, FakeSteamDb, fakeAuth, fakeFetch } from './helpers/fakes.ts';
import { authHeader, post } from './helpers/fixtures.ts';
import { addUser, bootDb, pgRpc } from './helpers/pg.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe('steam-link', () => {
  const env = (k: string) => ({ STEAM_WEB_API_KEY: 'KEY123', STEAM_APP_ID: '480' })[k];
  const ok = (steamid: string) => ({ body: { response: { params: { result: 'OK', steamid, ownersteamid: steamid, vacbanned: false, publisherbanned: false } } } });
  function setup(answer: Parameters<typeof fakeFetch>[0], e: (k: string) => string | undefined = env) {
    const db = new FakeSteamDb();
    const fetch = fakeFetch(answer);
    const handler = steamLinkHandler({ auth: fakeAuth({ a: A, b: B }), db, fetch, env: e });
    const send = (body: unknown, token: string | null = 'a') => handler(post('https://p.test/steam-link', body, token ? authHeader(token) : {}));
    return { db, fetch, send };
  }

  it('verifies the ticket with Steam and links the Steam ID', async () => {
    const { send, fetch, db } = setup(() => ok('76561198000000001'));
    const res = await send({ ticket: '140000002A0B' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ steamId: '76561198000000001' });
    const url = new URL(fetch.calls[0]!.url);
    expect(`${url.origin}${url.pathname}`).toBe(STEAM_AUTH_URL.replace(/\/$/, '') + '/');
    expect(Object.fromEntries(url.searchParams)).toEqual({ key: 'KEY123', appid: '480', ticket: '140000002A0B' });
    expect(db.links.get('76561198000000001')).toBe(A);
  });

  it('answers 409 when the Steam ID belongs to another account, and allows re-linking your own', async () => {
    const { send, db } = setup(() => ok('76561198000000001'));
    db.links.set('76561198000000001', B);
    const res = await send({ ticket: 'AA' });
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toBe('steam_already_linked');
    db.links.set('76561198000000001', A);
    expect((await send({ ticket: 'AA' })).status).toBe(200);
  });

  it('answers 400 for a ticket Steam rejects, and 502 when Steam is down', async () => {
    const bad = setup(() => ({ body: { response: { error: { errorcode: 3, errordesc: 'Invalid ticket' } } } }));
    const res = await bad.send({ ticket: 'AA' });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe('invalid_ticket');
    expect((await setup(() => ({ body: { response: { params: { result: 'OK', steamid: 'abc' } } } })).send({ ticket: 'AA' })).status).toBe(400);
    expect((await setup(() => new Error('down')).send({ ticket: 'AA' })).status).toBe(502);
    expect((await setup(() => ({ status: 503 })).send({ ticket: 'AA' })).status).toBe(502);
  });

  it('needs a session, a hex ticket and a configured server; never echoes the key in an error', async () => {
    const { send, fetch } = setup(() => ok('76561198000000001'));
    expect((await send({ ticket: 'AA' }, null)).status).toBe(401);
    expect((await send({ ticket: 'not hex!' })).status).toBe(400);
    expect((await send({})).status).toBe(400);
    expect(fetch.calls).toHaveLength(0);
    const unconfigured = setup(() => ok('76561198000000001'), () => undefined);
    const res = await unconfigured.send({ ticket: 'AA' });
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain('KEY123');
    const down = await setup(() => new Error('connect ECONNREFUSED ?key=KEY123')).send({ ticket: 'AA' });
    expect(await down.text()).not.toContain('KEY123');
  });

  it('rate limits per user', async () => {
    const { send } = setup(() => ok('76561198000000001'));
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await send({ ticket: 'AA' })).status);
    expect(codes[10]).toBe(429);
  });
});

describe('delete-account', () => {
  function setup() {
    const log: string[] = [];
    const db = new FakeRateLimit();
    const account: AccountStore = {
      removeReplays: async (u) => (log.push(`replays:${u}`), 2),
      deleteUser: async (u) => void log.push(`user:${u}`),
    };
    const handler = deleteAccountHandler({ auth: fakeAuth({ a: A }), db, account });
    const send = (body: unknown, token: string | null = 'a') => handler(post('https://p.test/delete-account', body, token ? authHeader(token) : {}));
    return { log, db, account, send };
  }

  it('removes the replay objects first, then the user, and answers 204', async () => {
    const { send, log } = setup();
    const res = await send({ confirm: 'DELETE' });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(log).toEqual([`replays:${A}`, `user:${A}`]);
  });

  it('needs a session and the exact confirmation, and touches nothing otherwise', async () => {
    const { send, log } = setup();
    expect((await send({ confirm: 'DELETE' }, null)).status).toBe(401);
    expect((await send({ confirm: 'delete' })).status).toBe(400);
    expect((await send({})).status).toBe(400);
    expect(log).toEqual([]);
  });

  it('keeps the account when the storage step fails, so the call can be repeated', async () => {
    const { send, log, account } = setup();
    account.removeReplays = async () => {
      throw new Error('storage down');
    };
    const res = await send({ confirm: 'DELETE' });
    expect(res.status).toBe(500);
    expect(log).toEqual([]);
  });

  it('allows 3 a hour', async () => {
    const { send, db } = setup();
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await send({ confirm: 'DELETE' })).status);
    expect(codes).toEqual([204, 204, 204, 429]);
    expect(db.calls[0]).toMatchObject({ max: 3, windowSeconds: 3600 });
  });
});

describe('cleanup-replays', () => {
  const NOW = new Date('2026-11-25T12:00:00Z');
  const obj = (path: string, minutesAgo: number): ReplayObject => ({ path, createdAt: new Date(NOW.getTime() - minutesAgo * 60_000) });
  function setup(batches: ReplayObject[][]) {
    const refs = new FakeReplayRefs();
    const removed: string[] = [];
    const handler = cleanupReplaysHandler({
      env: (k) => (k === 'SUPABASE_SERVICE_ROLE_KEY' ? 'service-key' : undefined),
      db: refs,
      bucket: {
        async *list() {
          yield* batches;
        },
        remove: async (p) => void removed.push(...p),
      },
      now: () => NOW,
    });
    const send = (token: string | null = 'service-key') => handler(post('https://p.test/cleanup-replays', {}, token ? authHeader(token) : {}));
    return { refs, removed, send };
  }

  it('removes objects that no run references and leaves referenced and fresh ones', async () => {
    const { send, refs, removed } = setup([[obj('u1/a.json.gz', 600), obj('u1/b.json.gz', 600)], [obj('u2/c.json.gz', 600), obj('u2/new.json.gz', 5)]]);
    refs.used.add('u1/a.json.gz');
    const res = await send();
    expect(await res.json()).toEqual({ removed: 2 });
    expect(removed.sort()).toEqual(['u1/b.json.gz', 'u2/c.json.gz']);
  });

  it('accepts only the service role key (not the anon key or no key)', async () => {
    const { send, removed } = setup([[obj('u1/a.json.gz', 600)]]);
    for (const token of [null, 'anon-key', 'service-ke', 'service-key-x']) {
      const res = await send(token);
      expect(res.status, String(token)).toBe(401);
    }
    expect(removed).toEqual([]);
  });

  it('does nothing and answers {removed: 0} for an empty bucket', async () => {
    expect(await (await setup([]).send()).json()).toEqual({ removed: 0 });
  });
});

describe('cleanup against the real database (PGlite)', () => {
  let pg: PGlite;
  beforeAll(async () => {
    pg = await bootDb();
  });
  afterAll(async () => {
    await pg.close();
  });

  it('knows which replay paths a run still references', async () => {
    const u = await addUser(pg, 'p@example.test');
    const chart = (await pg.query<{ id: string }>(`insert into charts (chart_hash, hand, note_count, duration_ms) values ($1,'both',1,1000) returning id`, ['a'.repeat(64)])).rows[0]!.id;
    await pg.query(
      `insert into runs (user_id, chart_id, client_run_id, mode, speed_pct, score, points, accuracy_pct, grade, max_combo, status, replay_path, app_version, scoring_version, played_at)
       values ($1,$2,gen_random_uuid(),'rhythm',100,50,500,50,'D',3,'verified',$3,'0.1.0',1,now())`,
      [u, chart, `${u}/kept.json.gz`],
    );
    const db = createDb(pgRpc(pg));
    expect(await db.inUse([`${u}/kept.json.gz`, `${u}/orphan.json.gz`])).toEqual([`${u}/kept.json.gz`]);
    expect(await db.inUse([])).toEqual([]);
    expect(await db.inUse([`${u}/orphan.json.gz`])).toEqual([]);
  });
});
