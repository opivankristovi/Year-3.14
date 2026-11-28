/**
 * Row level security and database logic, against a real Postgres (PGlite) with the project's migrations applied.
 * Seeding runs as the superuser; every assertion about access runs as a Supabase API role.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addUser, as, bootDb, pgRpc } from './helpers/pg';
import { levelForXp } from '../functions/_shared/xp';

let pg: PGlite;
let chartId: string;
let chartHash: string;
let catalogueChartId: string;
let A: string;
let B: string;
let C: string;

const hash = (n: number) => n.toString(16).padStart(64, '0');
let runSeq = 0;

async function insertRun(o: {
  user: string;
  chart?: string;
  status?: string;
  points?: number;
  speed?: number;
  mode?: string;
  playedAt?: string;
}) {
  const r = await pg.query<{ id: string }>(
    `insert into runs (user_id, chart_id, client_run_id, mode, speed_pct, score, points, accuracy_pct, grade, max_combo,
                       status, app_version, scoring_version, played_at)
     values ($1, $2, gen_random_uuid(), $3, $4, 80, $5, 80, 'B', 10, $6, '0.1.0', 1, $7) returning id`,
    [o.user, o.chart ?? chartId, o.mode ?? 'performance', o.speed ?? 100, o.points ?? 1000, o.status ?? 'verified', o.playedAt ?? `2026-11-0${1 + (runSeq++ % 9)}T10:00:00Z`],
  );
  return r.rows[0]!.id;
}

const denied = /permission denied|row-level security|violates/i;

beforeAll(async () => {
  pg = await bootDb();
  A = await addUser(pg, 'a@example.test');
  B = await addUser(pg, 'b@example.test');
  C = await addUser(pg, 'c@example.test');
  chartHash = hash(1);
  chartId = (await pg.query<{ id: string }>(`insert into charts (chart_hash, hand, note_count, duration_ms) values ($1, 'both', 100, 60000) returning id`, [chartHash])).rows[0]!.id;
  catalogueChartId = (
    await pg.query<{ id: string }>(
      `insert into charts (chart_hash, hand, note_count, duration_ms, difficulty, is_catalogue, catalogue_title)
       values ($1, 'both', 80, 90000, 3, true, 'Test Song') returning id`,
      [hash(2)],
    )
  ).rows[0]!.id;
});

afterAll(async () => {
  await pg.close();
});

describe('profiles', () => {
  it('creates a placeholder profile for every new auth user', async () => {
    const r = await pg.query<{ display_name: string; xp: string; level: number }>(`select display_name, xp::text, level from profiles where id = $1`, [A]);
    expect(r.rows[0]!.display_name).toMatch(/^player_[0-9a-f]{12}$/);
    expect(r.rows[0]!.xp).toBe('0');
    expect(r.rows[0]!.level).toBe(1);
  });

  it('is readable by anyone, including anonymous clients', async () => {
    const rows = await as(pg, 'anon', null, async () => (await pg.query(`select id from profiles`)).rows);
    expect(rows.length).toBeGreaterThanOrEqual(3);
  });

  it('lets a user change their own display_name and country only', async () => {
    const r = await as(pg, 'authenticated', A, () => pg.query(`update profiles set display_name = 'Alpha_Ace', country = 'NL' where id = $1`, [A]));
    expect(r.affectedRows).toBe(1);
  });

  it('refuses to change xp, level or steam_id, even on the own row', async () => {
    for (const col of ['xp = 999999', 'level = 50', `steam_id = '76561198000000001'`]) {
      await expect(as(pg, 'authenticated', A, () => pg.query(`update profiles set ${col} where id = $1`, [A]))).rejects.toThrow(denied);
    }
    const r = await pg.query<{ xp: string; level: number; steam_id: string | null }>(`select xp::text, level, steam_id from profiles where id = $1`, [A]);
    expect(r.rows[0]).toEqual({ xp: '0', level: 1, steam_id: null });
  });

  it("cannot touch another user's profile (the update matches no rows)", async () => {
    const r = await as(pg, 'authenticated', B, () => pg.query(`update profiles set display_name = 'Hijacked' where id = $1`, [A]));
    expect(r.affectedRows).toBe(0);
    const name = (await pg.query<{ display_name: string }>(`select display_name from profiles where id = $1`, [A])).rows[0]!.display_name;
    expect(name).toBe('Alpha_Ace');
  });

  it('cannot insert or delete profiles, and anon cannot update', async () => {
    await expect(as(pg, 'authenticated', B, () => pg.query(`insert into profiles (id, display_name) values (gen_random_uuid(), 'Fake_One')`))).rejects.toThrow(denied);
    await expect(as(pg, 'authenticated', B, () => pg.query(`delete from profiles where id = $1`, [B]))).rejects.toThrow(denied);
    await expect(as(pg, 'anon', null, () => pg.query(`update profiles set display_name = 'Nope_Nope' where id = $1`, [A]))).rejects.toThrow(denied);
  });

  it('keeps display names unique regardless of case', async () => {
    await expect(as(pg, 'authenticated', B, () => pg.query(`update profiles set display_name = 'ALPHA_ace' where id = $1`, [B]))).rejects.toThrow(/duplicate key|unique/i);
    await expect(as(pg, 'authenticated', B, () => pg.query(`update profiles set display_name = 'ab' where id = $1`, [B]))).rejects.toThrow(/check/i);
  });
});

describe('runs', () => {
  let pendingA: string;
  let rejectedA: string;
  let flaggedA: string;
  let verifiedA: string;

  beforeAll(async () => {
    verifiedA = await insertRun({ user: A, status: 'verified', points: 5000 });
    pendingA = await insertRun({ user: A, status: 'pending' });
    rejectedA = await insertRun({ user: A, status: 'rejected' });
    flaggedA = await insertRun({ user: A, status: 'flagged' });
  });

  it("hides a user's pending, rejected and flagged runs from other users", async () => {
    const seen = await as(pg, 'authenticated', B, async () => (await pg.query<{ id: string }>(`select id from runs where user_id = $1`, [A])).rows.map((r) => r.id));
    expect(seen).toContain(verifiedA);
    for (const hidden of [pendingA, rejectedA, flaggedA]) expect(seen).not.toContain(hidden);
  });

  it('shows anonymous clients only verified runs', async () => {
    const seen = await as(pg, 'anon', null, async () => (await pg.query<{ status: string }>(`select status from runs`)).rows);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen.map((r) => r.status))).toEqual(new Set(['verified']));
  });

  it('lets the owner see all of their own runs', async () => {
    const seen = await as(pg, 'authenticated', A, async () => (await pg.query<{ id: string }>(`select id from runs where user_id = $1`, [A])).rows.map((r) => r.id));
    for (const mine of [verifiedA, pendingA, rejectedA, flaggedA]) expect(seen).toContain(mine);
  });

  it('cannot be inserted, updated or deleted by a signed-in user', async () => {
    await expect(
      as(pg, 'authenticated', A, () =>
        pg.query(
          `insert into runs (user_id, chart_id, client_run_id, mode, speed_pct, score, points, accuracy_pct, grade, max_combo, status, app_version, scoring_version, played_at)
           values ($1, $2, gen_random_uuid(), 'performance', 100, 100, 99999, 100, 'S', 1, 'verified', '0.1.0', 1, now())`,
          [A, chartId],
        ),
      ),
    ).rejects.toThrow(denied);
    await expect(as(pg, 'authenticated', A, () => pg.query(`update runs set status = 'verified', points = 99999 where id = $1`, [pendingA]))).rejects.toThrow(denied);
    await expect(as(pg, 'authenticated', A, () => pg.query(`delete from runs where id = $1`, [verifiedA]))).rejects.toThrow(denied);
    await expect(as(pg, 'anon', null, () => pg.query(`delete from runs`))).rejects.toThrow(denied);
  });
});

describe('charts, achievements and daily challenges', () => {
  it('are readable by anyone but not writable by API roles', async () => {
    const n = await as(pg, 'anon', null, async () => (await pg.query(`select id from charts`)).rowCount);
    expect(n).toBeGreaterThanOrEqual(2);
    expect(await as(pg, 'anon', null, async () => (await pg.query(`select key from achievements`)).rowCount)).toBe(10);
    await expect(as(pg, 'authenticated', A, () => pg.query(`update charts set is_catalogue = true where id = $1`, [chartId]))).rejects.toThrow(denied);
    await expect(as(pg, 'authenticated', A, () => pg.query(`insert into user_achievements (user_id, achievement_key) values ($1, 's_rank')`, [A]))).rejects.toThrow(denied);
    await expect(as(pg, 'authenticated', A, () => pg.query(`insert into daily_challenges (day, chart_id) values (current_date, $1)`, [catalogueChartId]))).rejects.toThrow(denied);
  });

  it('only allows catalogue charts as a daily challenge', async () => {
    await expect(pg.query(`insert into daily_challenges (day, chart_id) values ('2030-01-01', $1)`, [chartId])).rejects.toThrow(/catalogue chart/);
    const ok = await pg.query(`insert into daily_challenges (day, chart_id) values ('2030-01-01', $1)`, [catalogueChartId]);
    expect(ok.affectedRows).toBe(1);
    await expect(pg.query(`update daily_challenges set chart_id = $1 where day = '2030-01-01'`, [chartId])).rejects.toThrow(/catalogue chart/);
  });

  it('fills today and tomorrow, preferring the chart used least recently', async () => {
    await pg.exec(`delete from daily_challenges`);
    const two = await pg.query<{ id: string }>(
      `insert into charts (chart_hash, hand, note_count, duration_ms, is_catalogue, catalogue_title) values ($1,'both',10,10000,true,'Second Song') returning id`,
      [hash(3)],
    );
    const made = (await as(pg, 'service_role', null, async () => (await pg.query<{ n: number }>(`select ensure_daily_challenges() as n`)).rows[0]!.n));
    expect(made).toBe(2);
    const days = (await pg.query<{ chart_id: string }>(`select chart_id from daily_challenges order by day`)).rows.map((r) => r.chart_id);
    expect(new Set(days).size).toBe(2); // two catalogue charts, two days: never the same one twice while the other is unused
    expect(new Set(days)).toEqual(new Set([catalogueChartId, two.rows[0]!.id]));
    const again = await as(pg, 'service_role', null, async () => (await pg.query<{ n: number }>(`select ensure_daily_challenges() as n`)).rows[0]!.n);
    expect(again).toBe(0);
    await pg.exec(`delete from daily_challenges; delete from charts where chart_hash = '${hash(3)}'`);
  });
});

describe('get_leaderboard', () => {
  let board: string;
  let boardChart: string;
  const names: Record<string, string> = {};

  beforeAll(async () => {
    board = hash(100);
    boardChart = (await pg.query<{ id: string }>(`insert into charts (chart_hash, hand, note_count, duration_ms) values ($1,'both',50,50000) returning id`, [board])).rows[0]!.id;
    const [a, b, c] = [A, B, C];
    names[a] = 'Alpha_Ace';
    await pg.query(`update profiles set display_name = 'Bravo_Boss' where id = $1`, [b]);
    await pg.query(`update profiles set display_name = 'Charlie_Cat' where id = $1`, [c]);
    names[b] = 'Bravo_Boss';
    names[c] = 'Charlie_Cat';
    // A: best verified full-speed run is 7000 (a better run at 80% speed and a flagged 9999 must not count)
    await insertRun({ user: a, chart: boardChart, points: 6000, playedAt: '2026-11-01T10:00:00Z' });
    await insertRun({ user: a, chart: boardChart, points: 7000, playedAt: '2026-11-02T10:00:00Z' });
    await insertRun({ user: a, chart: boardChart, points: 8500, speed: 80, playedAt: '2026-11-03T10:00:00Z' });
    await insertRun({ user: a, chart: boardChart, points: 9999, status: 'flagged', playedAt: '2026-11-03T11:00:00Z' });
    // B: 7000 as well but later: ranks below A on the tie-break
    await insertRun({ user: b, chart: boardChart, points: 7000, playedAt: '2026-11-04T10:00:00Z' });
    // C: 9000 in the other mode must not appear in 'performance'; only 5000 here, and a rejected 9500
    await insertRun({ user: c, chart: boardChart, points: 5000, playedAt: '2026-11-05T10:00:00Z' });
    await insertRun({ user: c, chart: boardChart, points: 9500, status: 'rejected', playedAt: '2026-11-05T11:00:00Z' });
    await insertRun({ user: c, chart: boardChart, points: 9000, mode: 'rhythm', playedAt: '2026-11-05T12:00:00Z' });
  });

  const lb = (mode: string, limit = 50, offset = 0) =>
    as(pg, 'anon', null, async () =>
      (await pg.query<{ rank: string; display_name: string; points: number }>(`select rank::text, display_name, points from get_leaderboard($1, $2, $3, $4)`, [board, mode, limit, offset])).rows,
    );

  it('ranks the best verified full-speed run per player, earliest first on ties, without flagged or rejected runs', async () => {
    expect(await lb('performance')).toEqual([
      { rank: '1', display_name: 'Alpha_Ace', points: 7000 },
      { rank: '2', display_name: 'Bravo_Boss', points: 7000 },
      { rank: '3', display_name: 'Charlie_Cat', points: 5000 },
    ]);
  });

  it('keeps modes apart and pages', async () => {
    expect(await lb('rhythm')).toEqual([{ rank: '1', display_name: 'Charlie_Cat', points: 9000 }]);
    expect((await lb('performance', 1, 1)).map((r) => r.display_name)).toEqual(['Bravo_Boss']);
    expect(await lb('performance', 0)).toEqual([]);
  });

  it('is empty for an unknown chart', async () => {
    const rows = await as(pg, 'anon', null, async () => (await pg.query(`select * from get_leaderboard($1, 'performance')`, [hash(999)])).rows);
    expect(rows).toEqual([]);
  });

  it('agrees with board_rank used by submit-run', async () => {
    const rank = (u: string) => as(pg, 'service_role', null, async () => (await pg.query<{ r: string | null }>(`select board_rank($1, 'performance', $2)::text as r`, [boardChart, u])).rows[0]!.r);
    expect([await rank(A), await rank(B), await rank(C)]).toEqual(['1', '2', '3']);
  });
});

describe('reports, server-only tables and the removed payment objects', () => {
  it('has no payment tables or functions left (the app is free)', async () => {
    const tables = (await pg.query<{ table_name: string }>(`select table_name from information_schema.tables where table_schema = 'public' and table_name in ('entitlements', 'webhook_events')`)).rows;
    expect(tables).toEqual([]);
    const fns = (await pg.query<{ proname: string }>(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (proname like 'entitlement\_%' or proname like 'webhook\_%' or proname = 'my_entitlement')`)).rows;
    expect(fns).toEqual([]);
  });

  it('lets a user file reports as themselves and read only their own', async () => {
    await as(pg, 'authenticated', A, () => pg.query(`insert into reports (reporter_id, target_user_id, reason, note) values ($1, $2, 'offensive_name', 'rude')`, [A, B]));
    await expect(as(pg, 'authenticated', A, () => pg.query(`insert into reports (reporter_id, target_user_id, reason) values ($1, $2, 'cheating')`, [B, C]))).rejects.toThrow(denied);
    await expect(as(pg, 'authenticated', A, () => pg.query(`insert into reports (reporter_id, target_user_id, reason, status) values ($1, $2, 'other', 'dismissed')`, [A, B]))).rejects.toThrow(denied);
    expect(await as(pg, 'authenticated', A, async () => (await pg.query(`select id from reports`)).rowCount)).toBe(1);
    expect(await as(pg, 'authenticated', B, async () => (await pg.query(`select id from reports`)).rowCount)).toBe(0);
    expect(await as(pg, 'authenticated', B, async () => (await pg.query(`select id from reports where target_user_id = $1`, [B])).rowCount)).toBe(0);
    await expect(as(pg, 'authenticated', A, () => pg.query(`update reports set status = 'dismissed'`))).rejects.toThrow(denied);
    await expect(as(pg, 'anon', null, () => pg.query(`select id from reports`))).rejects.toThrow(denied);
  });

  it('keeps rate_limits away from API roles', async () => {
    for (const role of ['anon', 'authenticated'] as const) {
      await expect(as(pg, role, A, () => pg.query(`select * from rate_limits`))).rejects.toThrow(denied);
    }
  });

  it('keeps the service-only functions away from API roles', async () => {
    for (const role of ['anon', 'authenticated'] as const) {
      await expect(as(pg, role, A, () => pg.query(`select hit_rate_limit('x', 1, 60)`))).rejects.toThrow(denied);
      await expect(as(pg, role, A, () => pg.query(`select record_run('{}'::jsonb, 0, '{}')`))).rejects.toThrow(denied);
      await expect(as(pg, role, A, () => pg.query(`select link_steam($1, '76561198000000002')`, [A]))).rejects.toThrow(denied);
    }
  });
});

describe('replays bucket', () => {
  it('is private, size limited, and readable only by the owner of the folder', async () => {
    const b = (await pg.query<{ public: boolean; file_size_limit: string }>(`select public, file_size_limit::text from storage.buckets where id = 'replays'`)).rows[0]!;
    expect(b.public).toBe(false);
    expect(b.file_size_limit).toBe('1048576');
    await pg.query(`insert into storage.objects (bucket_id, name) values ('replays', $1), ('replays', $2)`, [`${A}/run1.json.gz`, `${B}/run2.json.gz`]);
    const seenA = await as(pg, 'authenticated', A, async () => (await pg.query<{ name: string }>(`select name from storage.objects`)).rows.map((r) => r.name));
    expect(seenA).toEqual([`${A}/run1.json.gz`]);
    expect(await as(pg, 'anon', null, async () => (await pg.query(`select name from storage.objects`)).rowCount)).toBe(0);
  });

  it('cannot be written by a signed-in user (writes are service role only)', async () => {
    await expect(as(pg, 'authenticated', A, () => pg.query(`insert into storage.objects (bucket_id, name) values ('replays', $1)`, [`${A}/mine.json.gz`]))).rejects.toThrow(denied);
    await expect(as(pg, 'authenticated', A, () => pg.query(`delete from storage.objects where name like $1`, [`${A}/%`]))).resolves.toMatchObject({ affectedRows: 0 });
  });
});

describe('hit_rate_limit', () => {
  const hit = (key: string, max: number, win: number) =>
    as(pg, 'service_role', null, async () => (await pg.query<{ ok: boolean }>(`select hit_rate_limit($1, $2, $3) as ok`, [key, max, win])).rows[0]!.ok);

  it('allows up to the maximum per window, then refuses', async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await hit('k:count', 3, 3600));
    expect(results).toEqual([true, true, true, false]);
  });

  it('counts keys separately', async () => {
    expect(await hit('k:one', 1, 3600)).toBe(true);
    expect(await hit('k:one', 1, 3600)).toBe(false);
    expect(await hit('k:two', 1, 3600)).toBe(true);
  });

  it('starts counting again when the window rolls over', async () => {
    expect(await hit('k:roll', 1, 1)).toBe(true);
    expect(await hit('k:roll', 1, 1)).toBe(false);
    await new Promise((r) => setTimeout(r, 1100));
    expect(await hit('k:roll', 1, 1)).toBe(true);
  });

  it('rejects nonsense arguments', async () => {
    await expect(hit('k:bad', 1, 0)).rejects.toThrow(/bad rate limit/);
  });
});

describe('level_for_xp', () => {
  it('matches the client formula in app/src/core/web/player.ts', async () => {
    for (const xp of [0, 1, 99, 100, 101, 249, 250, 251, 599, 600, 1000, 5000, 123456]) {
      const r = await pg.query<{ l: number }>(`select level_for_xp($1::bigint) as l`, [xp]);
      expect(r.rows[0]!.l, `xp ${xp}`).toBe(levelForXp(xp).level);
    }
  });
});

describe('record_run', () => {
  const runBody = (user: string, chart: string, over: Record<string, unknown> = {}) => ({
    user_id: user,
    chart_id: chart,
    client_run_id: crypto.randomUUID(),
    mode: 'performance',
    speed_pct: 100,
    score: 90,
    points: 1234,
    accuracy_pct: 91.5,
    grade: 'A',
    max_combo: 40,
    perfect: 30,
    great: 5,
    good: 1,
    miss: 0,
    status: 'verified',
    reject_reason: null,
    replay_path: null,
    app_version: '0.1.0',
    scoring_version: 1,
    played_at: '2026-11-20T10:00:00Z',
    ...over,
  });
  const rpc = () => pgRpc(pg);

  it('inserts a verified run, awards XP, level and achievements atomically, and is idempotent', async () => {
    const u = await addUser(pg, 'rec@example.test');
    const body = runBody(u, chartId);
    const first = (await rpc()('record_run', { p_run: body, p_xp: 700, p_achievements: ['first_song', 's_rank', 'not_an_achievement'] })) as Record<string, unknown>;
    expect(first).toMatchObject({ inserted: true, status: 'verified', xp_gained: 700, rank: expect.any(Number), achievements: ['first_song', 's_rank'] });
    const prof = (await pg.query<{ xp: string; level: number }>(`select xp::text, level from profiles where id = $1`, [u])).rows[0]!;
    expect(prof.xp).toBe('700');
    expect(prof.level).toBe(levelForXp(700).level);
    expect(first.level).toBe(prof.level);

    const second = (await rpc()('record_run', { p_run: body, p_xp: 700, p_achievements: ['first_song'] })) as Record<string, unknown>;
    expect(second).toMatchObject({ inserted: false, run_id: first.run_id, xp_gained: 700, achievements: ['first_song', 's_rank'] });
    expect((await pg.query<{ xp: string }>(`select xp::text from profiles where id = $1`, [u])).rows[0]!.xp).toBe('700');
    expect((await pg.query(`select 1 from runs where user_id = $1`, [u])).rowCount).toBe(1);
    expect((await pg.query(`select 1 from user_achievements where user_id = $1`, [u])).rowCount).toBe(2);
  });

  it('awards nothing for rejected or flagged runs', async () => {
    const u = await addUser(pg, 'rej@example.test');
    const res = (await rpc()('record_run', { p_run: runBody(u, chartId, { status: 'flagged', reject_reason: 'inhuman_timing' }), p_xp: 500, p_achievements: ['first_song'] })) as Record<string, unknown>;
    expect(res).toMatchObject({ status: 'flagged', reason: 'inhuman_timing', xp_gained: 0, achievements: [], rank: null });
    expect((await pg.query<{ xp: string }>(`select xp::text from profiles where id = $1`, [u])).rows[0]!.xp).toBe('0');
  });

  it('reports history through run_context', async () => {
    const u = await addUser(pg, 'ctx@example.test');
    await pg.query(`insert into daily_challenges (day, chart_id, mode) values ('2030-01-01', $1, 'performance') on conflict (day) do nothing`, [catalogueChartId]);
    const ctx0 = (await rpc()('run_context', { p_user: u, p_chart_id: catalogueChartId, p_mode: 'performance', p_played_at: '2030-01-01T12:00:00Z' })) as Record<string, unknown>;
    expect(ctx0).toEqual({ best_score: null, prior_clear: false, distinct_charts: 0, is_daily: true });
    await rpc()('record_run', { p_run: runBody(u, catalogueChartId, { score: 77 }), p_xp: 10, p_achievements: [] });
    const ctx1 = (await rpc()('run_context', { p_user: u, p_chart_id: catalogueChartId, p_mode: 'performance', p_played_at: '2030-01-01T23:59:00Z' })) as Record<string, unknown>;
    expect(ctx1).toEqual({ best_score: 77, prior_clear: true, distinct_charts: 1, is_daily: true }); // the daily row for 2030-01-01 uses this chart
    const ctx2 = (await rpc()('run_context', { p_user: u, p_chart_id: catalogueChartId, p_mode: 'rhythm', p_played_at: '2030-01-01T10:00:00Z' })) as Record<string, unknown>;
    expect(ctx2).toMatchObject({ best_score: null, prior_clear: true, is_daily: false });
  });

  it('upsert_chart never overwrites an existing chart', async () => {
    const res = (await rpc()('upsert_chart', { p_hash: hash(2), p_hand: 'left', p_note_count: 1, p_duration_ms: 1 })) as Record<string, unknown>;
    expect(res).toMatchObject({ id: catalogueChartId, is_catalogue: true, hand: 'both' });
    const fresh = (await rpc()('upsert_chart', { p_hash: hash(4242), p_hand: 'right', p_note_count: 12, p_duration_ms: 3000 })) as Record<string, unknown>;
    expect(fresh).toMatchObject({ is_catalogue: false, hand: 'right', difficulty: null });
  });

  it('link_steam answers conflict for an id owned by another account', async () => {
    const u1 = await addUser(pg, 's1@example.test');
    const u2 = await addUser(pg, 's2@example.test');
    expect(await rpc()('link_steam', { p_user: u1, p_steam_id: '76561198000000099' })).toBe('ok');
    expect(await rpc()('link_steam', { p_user: u1, p_steam_id: '76561198000000099' })).toBe('ok');
    expect(await rpc()('link_steam', { p_user: u2, p_steam_id: '76561198000000099' })).toBe('conflict');
  });
});

describe('deleting an account', () => {
  it('cascades through profile, runs, achievements and reports', async () => {
    const u = await addUser(pg, 'gone@example.test');
    const other = await addUser(pg, 'stays@example.test');
    const run = await insertRun({ user: u });
    await pg.query(`insert into user_achievements (user_id, achievement_key, run_id) values ($1, 'first_song', $2)`, [u, run]);
    await pg.query(`insert into reports (reporter_id, target_user_id, reason) values ($1, $2, 'other')`, [u, other]);
    await pg.query(`insert into reports (reporter_id, target_run_id, reason) values ($1, $2, 'cheating')`, [other, run]);

    await pg.query(`delete from auth.users where id = $1`, [u]);

    const count = async (sql: string) => (await pg.query(sql, [u])).rowCount;
    expect(await count(`select 1 from profiles where id = $1`)).toBe(0);
    expect(await count(`select 1 from runs where user_id = $1`)).toBe(0);
    expect(await count(`select 1 from user_achievements where user_id = $1`)).toBe(0);
    expect(await count(`select 1 from reports where reporter_id = $1 or target_user_id = $1`)).toBe(0);
    expect((await pg.query(`select 1 from reports where target_run_id = $1`, [run])).rowCount).toBe(0);
    expect((await pg.query(`select 1 from profiles where id = $1`, [other])).rowCount).toBe(1);
  });
});
