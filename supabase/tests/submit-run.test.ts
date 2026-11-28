import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../functions/_shared/db.ts';
import { gunzip } from '../functions/_shared/gzip.ts';
import { xpFor } from '../functions/_shared/xp.ts';
import { submitRunHandler, type SubmitRunDeps } from '../functions/submit-run/handler.ts';
import { FakeRuns, FakeStore, fakeAuth } from './helpers/fakes.ts';
import { authHeader, buildRun, makeNotes, post } from './helpers/fixtures.ts';
import { addUser, bootDb, pgRpc } from './helpers/pg.ts';

const URL_ = 'https://project.test/functions/v1/submit-run';
const NOW = new Date('2026-11-25T12:00:00Z');
const USER = '11111111-1111-4111-8111-111111111111';

function setup() {
  const db = new FakeRuns();
  const replays = new FakeStore();
  let n = 0;
  const deps: SubmitRunDeps = {
    auth: fakeAuth({ tok: USER }),
    db,
    replays,
    now: () => NOW,
    randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  };
  const handler = submitRunHandler(deps);
  const send = (body: unknown, token: string | null = 'tok', headers: Record<string, string> = {}) =>
    handler(post(URL_, body, { ...(token ? authHeader(token) : {}), ...headers }));
  return { db, replays, send, handler };
}

const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;
const iso = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

describe('submit-run: a valid run', () => {
  it('is verified, ranked and earns XP by the engine formula', async () => {
    const { send, db, replays } = setup();
    const { body } = await buildRun({ playedAt: iso(-60_000) });
    const res = await send(body);
    expect(res.status).toBe(200);
    const out = (await res.json()) as Record<string, unknown>;
    expect(out).toMatchObject({ status: 'verified', rank: 1, level: 1 });
    expect(out.xpGained).toBe(xpFor({ mode: 'performance', score: body.claimed.score, newBest: true }, null, true));
    expect(out.achievements).toEqual(expect.arrayContaining(['first_song', 'both_hands']));
    expect(db.runs).toHaveLength(1);
    expect(db.runs[0]).toMatchObject({ user_id: USER, status: 'verified', score: body.claimed.score, points: body.claimed.points, mode: 'performance', perfect: body.claimed.counts.perfect });
    expect(db.charts.get(body.chartHash)).toMatchObject({ hand: 'both', noteCount: 40 });
    expect(replays.objects.size).toBe(1);
  });

  it('stores the gzipped input log under <user>/<run>.json.gz, and never the song notes', async () => {
    const { send, db, replays } = setup();
    const { body } = await buildRun({ playedAt: iso(-1000) });
    await send(body);
    const path = db.runs[0]!.replay_path!;
    expect(path).toBe(`${USER}/${db.runs[0]!.id}.json.gz`);
    const stored = JSON.parse(new TextDecoder().decode(await gunzip(replays.objects.get(path)!)));
    expect(stored.chartHash).toBe(body.chartHash);
    expect(stored.events.length).toBe(body.log.events.length);
    expect(stored).not.toHaveProperty('notes');
    expect(JSON.stringify(stored)).not.toContain('startMs');
  });

  it('adds the new-best and first-clear bonuses only when earned', async () => {
    const { send, db } = setup();
    db.context = { best_score: 99, prior_clear: true, distinct_charts: 3, is_daily: false };
    const { body } = await buildRun({ playedAt: iso(-1000) });
    const out = (await (await send(body)).json()) as { xpGained: number };
    expect(out.xpGained).toBe(xpFor({ mode: 'performance', score: body.claimed.score, newBest: false }, null, false));
    expect(db.xpAwarded[0]!.achievements).not.toContain('ten_songs');
  });

  it('uses the catalogue chart difficulty and the daily challenge achievement', async () => {
    const { send, db } = setup();
    db.chartOverrides = { difficulty: 6, isCatalogue: true };
    db.context = { best_score: null, prior_clear: false, distinct_charts: 9, is_daily: true };
    const { body } = await buildRun({ playedAt: iso(-1000), mode: 'rhythm' });
    const out = (await (await send(body)).json()) as { xpGained: number; achievements: string[] };
    expect(out.xpGained).toBe(xpFor({ mode: 'rhythm', score: body.claimed.score, newBest: true }, 6, true));
    expect(out.achievements).toEqual(expect.arrayContaining(['daily_first', 'ten_songs']));
  });

  it('is idempotent on clientRunId: a repeat returns the same result and records nothing twice', async () => {
    const { send, db, replays } = setup();
    const { body } = await buildRun({ playedAt: iso(-1000) });
    const first = await (await send(body)).json();
    const again = await (await send(body)).json();
    expect(again).toEqual(first);
    expect(db.runs).toHaveLength(1);
    expect(db.xpAwarded).toHaveLength(1);
    expect(replays.objects.size).toBe(1);
  });

  it('answers an upload that lost a race with the stored result (recordRun reports inserted: false)', async () => {
    const { send, db } = setup();
    const { body } = await buildRun({ playedAt: iso(-1000) });
    const first = await (await send(body)).json();
    db.getRunResult = async () => null; // the pre-check saw nothing, but the other request had already stored it
    const raced = await send(body);
    expect(raced.status).toBe(200);
    expect(await raced.json()).toEqual(first);
    expect(db.runs).toHaveLength(1);
    expect(db.xpAwarded).toHaveLength(1);
  });
});

describe('submit-run: verification', () => {
  it('rejects notes that do not hash to chartHash with 400', async () => {
    const { send, db } = setup();
    const { body } = await buildRun({ playedAt: iso(-1000) });
    body.notes[3] = { ...body.notes[3]!, pitch: body.notes[3]!.pitch + 1 };
    const res = await send(body);
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe('chart_hash_mismatch');
    expect(db.runs).toHaveLength(0);
  });

  it('records a claim that differs from the server score as rejected, with the server numbers and no XP', async () => {
    const { send, db, replays } = setup();
    const { body } = await buildRun({ playedAt: iso(-1000), spread: 90 });
    body.claimed = { ...body.claimed, score: Math.min(100, body.claimed.score + 5), points: body.claimed.points + 50000 };
    const res = await send(body);
    expect(res.status).toBe(200);
    const out = (await res.json()) as Record<string, unknown>;
    expect(out).toMatchObject({ status: 'rejected', reason: 'score_mismatch', xpGained: 0, achievements: [] });
    expect(out).not.toHaveProperty('rank');
    expect(db.runs[0]).toMatchObject({ status: 'rejected', reject_reason: 'score_mismatch', replay_path: null });
    expect(db.runs[0]!.points).not.toBe(body.claimed.points);
    expect(replays.objects.size).toBe(0);
  });

  it('rejects a claimed grade or combo that the log does not earn', async () => {
    const { send } = setup();
    const a = await buildRun({ playedAt: iso(-1000), skip: (i) => i % 4 === 0 });
    a.body.claimed = { ...a.body.claimed, grade: 'S' };
    expect(((await (await send(a.body)).json()) as { reason: string }).reason).toBe('score_mismatch');
    const b = await buildRun({ playedAt: iso(-1000), skip: (i) => i % 4 === 0 });
    b.body.claimed = { ...b.body.claimed, maxCombo: b.body.claimed.maxCombo + 1 };
    expect(((await (await send(b.body)).json()) as { reason: string }).reason).toBe('score_mismatch');
  });

  it('flags inhuman timing (sigma under 2 ms over 200+ notes): stored with its replay, no XP, no rank', async () => {
    const { send, db, replays } = setup();
    const { body } = await buildRun({ count: 240, spread: 0, playedAt: iso(-1000) });
    const res = await send(body);
    const out = (await res.json()) as Record<string, unknown>;
    expect(out).toMatchObject({ status: 'flagged', reason: 'inhuman_timing', xpGained: 0, achievements: [] });
    expect(out).not.toHaveProperty('rank');
    expect(db.runs[0]!.status).toBe('flagged');
    expect(replays.objects.size).toBe(1);
  });

  it('does not flag a short run with perfect timing (needs 200+ notes), nor a long human one', async () => {
    const { send } = setup();
    const short = await buildRun({ count: 60, spread: 0, playedAt: iso(-1000) });
    expect(((await (await send(short.body)).json()) as { status: string }).status).toBe('verified');
    const human = await buildRun({ count: 240, spread: 30, playedAt: iso(-1000), seed: 99 });
    expect(((await (await send(human.body)).json()) as { status: string }).status).toBe('verified');
  });

  it('treats a log with seeks or speed changes as not ranked', async () => {
    const { send } = setup();
    const { body } = await buildRun({ playedAt: iso(-1000) });
    body.log.controls = [{ atEvent: 4, kind: 'speed', pct: 80 }];
    const out = (await (await send(body)).json()) as { status: string; reason: string };
    expect(out).toMatchObject({ status: 'rejected', reason: 'controls_not_allowed' });
  });

  it('refuses a log that belongs to another run, and unknown scoring versions', async () => {
    const { send } = setup();
    const a = await buildRun({ playedAt: iso(-1000) });
    a.body.log.mode = 'rhythm';
    expect(await errorOf(await send(a.body))).toBe('log_mismatch');
    const b = await buildRun({ playedAt: iso(-1000) });
    b.body.scoringVersion = 2;
    b.body.log.scoringVersion = 2;
    expect(await errorOf(await send(b.body))).toBe('unsupported_scoring_version');
  });
});

describe('submit-run: playedAt window', () => {
  it('accepts a run from 29 days ago and refuses one from 31 days ago', async () => {
    const { send } = setup();
    const day = 24 * 3600 * 1000;
    expect((await send((await buildRun({ playedAt: iso(-29 * day) })).body)).status).toBe(200);
    const old = await send((await buildRun({ playedAt: iso(-31 * day) })).body);
    expect(old.status).toBe(400);
    expect(await errorOf(old)).toBe('played_at_too_old');
  });

  it('refuses a run from the future, but allows a few minutes of clock skew', async () => {
    const { send } = setup();
    const future = await send((await buildRun({ playedAt: iso(3600_000) })).body);
    expect(future.status).toBe(400);
    expect(await errorOf(future)).toBe('played_at_in_future');
    expect((await send((await buildRun({ playedAt: iso(120_000) })).body)).status).toBe(200);
  });
});

describe('submit-run: request checks', () => {
  it('answers 401 without a session, with a bad token, and does not touch the rate limiter', async () => {
    const { send, db } = setup();
    const { body } = await buildRun({ playedAt: iso(-1000) });
    const none = await send(body, null);
    expect(none.status).toBe(401);
    expect(await errorOf(none)).toBe('unauthenticated');
    expect((await send(body, 'wrong')).status).toBe(401);
    expect(db.calls).toHaveLength(0);
  });

  it('answers 429 with Retry-After once 30 runs a minute are exceeded', async () => {
    const { send, db } = setup();
    const { body } = await buildRun({ playedAt: iso(-1000) });
    db.deny = true;
    const res = await send(body);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(await errorOf(res)).toBe('rate_limited');
    expect(db.calls[0]).toMatchObject({ key: `submit-run:user:${USER}`, max: 30, windowSeconds: 60 });
  });

  it('counts requests per user against the real limit', async () => {
    const { send } = setup();
    const codes: number[] = [];
    for (let i = 0; i < 32; i++) codes.push((await send({ nope: true })).status);
    expect(codes.slice(0, 30).every((c) => c === 400)).toBe(true);
    expect(codes.slice(30)).toEqual([429, 429]);
  });

  it('answers 413 for a body over 2 MB, by size read and by Content-Length', async () => {
    const { send } = setup();
    const big = JSON.stringify({ pad: 'x'.repeat(2 * 1024 * 1024 + 10) });
    const streamed = await send(big);
    expect(streamed.status).toBe(413);
    expect(await errorOf(streamed)).toBe('payload_too_large');
    const declared = await send('{}', 'tok', { 'Content-Length': String(3 * 1024 * 1024) });
    expect(declared.status).toBe(413);
  });

  it('answers 400 for broken JSON and for bodies that fail validation, naming fields but not echoing values', async () => {
    const { send } = setup();
    const bad = await send('{not json');
    expect(bad.status).toBe(400);
    expect(await errorOf(bad)).toBe('invalid_json');

    const { body } = await buildRun({ playedAt: iso(-1000) });
    const cases: Record<string, (b: Record<string, any>) => void> = {
      'bad uuid': (b) => (b.clientRunId = 'not-a-uuid'),
      'bad hash': (b) => (b.chartHash = 'ABC'),
      'melody mode': (b) => (b.mode = 'melody'),
      'speed out of range': (b) => (b.speedPct = 500),
      'no notes': (b) => (b.notes = []),
      'bad pitch': (b) => (b.notes[0].pitch = 200),
      'bad date': (b) => (b.playedAt = 'yesterday'),
      'missing claim': (b) => delete b.claimed,
      'negative combo': (b) => (b.claimed.maxCombo = -1),
      'bad version string': (b) => (b.appVersion = '<script>'),
      'too many notes': (b) => (b.notes = Array.from({ length: 20_001 }, () => ({ pitch: 60, startMs: 1, durMs: 1 }))),
    };
    for (const [name, mutate] of Object.entries(cases)) {
      const copy = structuredClone(body) as Record<string, any>;
      mutate(copy);
      const res = await send(copy);
      expect(res.status, name).toBe(400);
      const err = ((await res.json()) as { error: { code: string; issues: { path: string }[] } }).error;
      expect(err.code, name).toBe('invalid_request');
      expect(err.issues.length, name).toBeGreaterThan(0);
    }
    const echoed = await (await send({ ...body, appVersion: '<script>secret</script>' })).text();
    expect(echoed).not.toContain('secret');
  });

  it('answers 405 to GET and a CORS preflight for OPTIONS', async () => {
    const { handler } = setup();
    expect((await handler(new Request(URL_, { method: 'GET' }))).status).toBe(405);
    const pre = await handler(new Request(URL_, { method: 'OPTIONS' }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization');
  });

  it('answers 500 (and leaks nothing) when storage fails, without recording a run', async () => {
    const { send, db, replays } = setup();
    replays.failNext = true;
    const res = await send((await buildRun({ playedAt: iso(-1000) })).body);
    expect(res.status).toBe(500);
    expect(await errorOf(res)).toBe('internal_error');
    expect(db.runs).toHaveLength(0);
  });
});

describe('submit-run against the real database (PGlite)', () => {
  let pg: PGlite;
  let uid: string;
  let other: string;
  let store: FakeStore;
  let send: (body: unknown, token?: string) => Promise<Response>;
  const day = (n: number) => iso(-n * 60_000);

  beforeAll(async () => {
    pg = await bootDb();
    uid = await addUser(pg, 'player@example.test');
    other = await addUser(pg, 'rival@example.test');
    store = new FakeStore();
    const db = createDb(pgRpc(pg));
    const handler = submitRunHandler({
      auth: fakeAuth({ tok: uid, rival: other }),
      db,
      replays: store,
      now: () => NOW,
      randomUUID: () => crypto.randomUUID(),
    });
    send = (body, token = 'tok') => handler(post(URL_, body, authHeader(token)));
  });
  afterAll(async () => {
    await pg.close();
  });

  it('records a verified run, awards XP and achievements, ranks it on the board and keeps it idempotent', async () => {
    const { body, hash } = await buildRun({ playedAt: day(10), count: 50 });
    const res = await send(body);
    expect(res.status).toBe(200);
    const out = (await res.json()) as { status: string; rank: number; xpGained: number; level: number; achievements: string[]; runId: string };
    expect(out).toMatchObject({ status: 'verified', rank: 1 });
    expect(out.xpGained).toBe(xpFor({ mode: 'performance', score: body.claimed.score, newBest: true }, null, true));
    expect(out.achievements).toEqual(expect.arrayContaining(['both_hands', 'first_song']));

    const prof = (await pg.query<{ xp: string; level: number }>(`select xp::text, level from profiles where id = $1`, [uid])).rows[0]!;
    expect(Number(prof.xp)).toBe(out.xpGained);
    expect(prof.level).toBe(out.level);
    const chart = (await pg.query<{ hand: string; note_count: number }>(`select hand, note_count from charts where chart_hash = $1`, [hash])).rows[0]!;
    expect(chart).toEqual({ hand: 'both', note_count: 50 });
    expect((await pg.query(`select 1 from user_achievements where user_id = $1`, [uid])).rowCount).toBe(out.achievements.length);

    const again = (await (await send(body)).json()) as typeof out;
    expect(again).toEqual(out);
    expect((await pg.query(`select 1 from runs where user_id = $1`, [uid])).rowCount).toBe(1);
    expect(Number((await pg.query<{ xp: string }>(`select xp::text from profiles where id = $1`, [uid])).rows[0]!.xp)).toBe(out.xpGained);

    const board = (await pg.query<{ rank: string; display_name: string; points: number }>(`select rank::text, display_name, points from get_leaderboard($1, 'performance')`, [hash])).rows;
    expect(board).toHaveLength(1);
    expect(board[0]!.rank).toBe('1');
  });

  it('pays the new-best bonus on a better second run and none on a worse one, and ranks players against each other', async () => {
    const notes = makeNotes(60, 5);
    const clean = await buildRun({ notes, spread: 20, seed: 3, playedAt: day(9) });
    const sloppy = await buildRun({ notes, spread: 110, seed: 4, playedAt: day(8) });
    expect(clean.body.claimed.points).toBeGreaterThan(sloppy.body.claimed.points);

    const rival = (await (await send(sloppy.body, 'rival')).json()) as { rank: number };
    expect(rival.rank).toBe(1);
    const mine = (await (await send(clean.body)).json()) as { rank: number; xpGained: number };
    expect(mine.rank).toBe(1);
    const rivalAgain = await buildRun({ notes, spread: 110, seed: 4, playedAt: day(7), clientRunId: crypto.randomUUID() });
    const second = (await (await send(rivalAgain.body, 'rival')).json()) as { rank: number; xpGained: number };
    expect(second.rank).toBe(2);
    expect(second.xpGained).toBe(xpFor({ mode: 'performance', score: sloppy.body.claimed.score, newBest: false }, null, false));
  });

  it('keeps flagged and rejected runs off the board and pays them nothing', async () => {
    const flagged = await buildRun({ count: 240, spread: 0, playedAt: day(6) });
    const f = (await (await send(flagged.body)).json()) as { status: string; xpGained: number };
    expect(f).toMatchObject({ status: 'flagged', xpGained: 0 });
    const lb = await pg.query(`select * from get_leaderboard($1, 'performance')`, [flagged.hash]);
    expect(lb.rowCount).toBe(0);
    const row = (await pg.query<{ replay_path: string; reject_reason: string }>(`select replay_path, reject_reason from runs where chart_id = (select id from charts where chart_hash = $1)`, [flagged.hash])).rows[0]!;
    expect(row.reject_reason).toBe('inhuman_timing');
    expect(store.objects.has(row.replay_path)).toBe(true);

    const bad = await buildRun({ playedAt: day(5), count: 33 });
    bad.body.claimed = { ...bad.body.claimed, points: bad.body.claimed.points + 1 };
    expect(((await (await send(bad.body)).json()) as { status: string }).status).toBe('rejected');
    expect((await pg.query(`select * from get_leaderboard($1, 'performance')`, [bad.hash])).rowCount).toBe(0);
  });

  it('unlocks ten_songs once ten distinct charts are verified', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await buildRun({ notes: makeNotes(20 + i, 500 + i), playedAt: day(100 + i) });
      await send(r.body, 'rival');
    }
    const keys = (await pg.query<{ achievement_key: string }>(`select achievement_key from user_achievements where user_id = $1`, [other])).rows.map((r) => r.achievement_key);
    expect(keys).toContain('ten_songs');
  });
});
