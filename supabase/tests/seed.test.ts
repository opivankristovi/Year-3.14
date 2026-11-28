import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_DIR } from '../scripts/gen-catalogue.ts';
import { PLAYERS, applySeed, buildSeed, type CatalogueChart, type SeedTarget } from '../scripts/seed-data.ts';
import { bootDb } from './helpers/pg.ts';

const catalogue = JSON.parse(readFileSync(join(SEED_DIR, 'catalogue.json'), 'utf8')) as CatalogueChart[];
const TODAY = new Date('2026-11-25T08:00:00Z');

describe('seed data', () => {
  it('is deterministic: the same inputs give the same data', () => {
    expect(buildSeed(catalogue, TODAY)).toEqual(buildSeed(catalogue, TODAY));
  });

  it('has about a dozen invented players with valid names, fake addresses and unique ids', () => {
    const seed = buildSeed(catalogue, TODAY);
    expect(seed.players).toHaveLength(12);
    expect(new Set(seed.players.map((p) => p.displayName.toLowerCase())).size).toBe(12);
    for (const p of seed.players) {
      expect(p.displayName.length).toBeGreaterThanOrEqual(3);
      expect(p.displayName.length).toBeLessThanOrEqual(24);
      expect(p.email).toMatch(/@seed\.keystrike\.invalid$/);
      expect(p.country).toMatch(/^[A-Z]{2}$/);
      expect(p.runs.length).toBeGreaterThan(2);
    }
    const ids = seed.players.flatMap((p) => p.runs.map((r) => r.clientRunId));
    expect(new Set(ids).size).toBe(ids.length);
    expect(PLAYERS.map((p) => p.name)).toEqual(seed.players.map((p) => p.displayName));
  });

  it('gives better players better scores, and some achievements to the top ones', () => {
    const seed = buildSeed(catalogue, TODAY);
    const avg = (p: (typeof seed.players)[number]) => p.runs.reduce((a, r) => a + r.score, 0) / p.runs.length;
    expect(avg(seed.players[0]!)).toBeGreaterThan(avg(seed.players[11]!) + 15);
    expect(seed.players.some((p) => p.achievements.length >= 3)).toBe(true);
    expect(seed.players[0]!.achievements).toContain('first_song');
    expect(seed.players[0]!.level).toBeGreaterThan(1);
  });

  it("picks today's UTC day and a catalogue chart for the daily challenge", () => {
    const seed = buildSeed(catalogue, TODAY);
    expect(seed.daily).toMatchObject({ day: '2026-11-25', mode: 'performance' });
    expect(catalogue.map((c) => c.chart_hash)).toContain(seed.daily.chartHash);
  });

  it('refuses an empty catalogue', () => {
    expect(() => buildSeed([], TODAY)).toThrow(/catalogue is empty/);
  });
});

describe('seed against the real schema (PGlite)', () => {
  let pg: PGlite;
  beforeAll(async () => {
    pg = await bootDb();
    await pg.exec(readFileSync(join(SEED_DIR, 'catalogue.sql'), 'utf8'));
  });
  afterAll(async () => {
    await pg.close();
  });

  const target = (): SeedTarget => ({
    async ensureUser(email) {
      const found = await pg.query<{ id: string }>(`select id from auth.users where email = $1`, [email]);
      if (found.rows[0]) return found.rows[0].id;
      return (await pg.query<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [email])).rows[0]!.id;
    },
    async chartIds(hashes) {
      const r = await pg.query<{ id: string; chart_hash: string }>(`select id, chart_hash from charts where chart_hash = any($1)`, [hashes]);
      return new Map(r.rows.map((x) => [x.chart_hash, x.id]));
    },
    async setProfile(userId, p) {
      await pg.query(`update profiles set display_name = $2, country = $3, xp = $4, level = $5 where id = $1`, [userId, p.display_name, p.country, p.xp, p.level]);
    },
    async upsertRuns(rows) {
      for (const r of rows) {
        await pg.query(
          `insert into runs (user_id, chart_id, client_run_id, mode, speed_pct, score, points, accuracy_pct, grade, max_combo,
                             perfect, great, good, miss, status, xp_gained, achievements, app_version, scoring_version, played_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
           on conflict (user_id, client_run_id) do update
             set points = excluded.points, score = excluded.score, xp_gained = excluded.xp_gained, achievements = excluded.achievements`,
          [
            r.user_id, r.chart_id, r.client_run_id, r.mode, r.speed_pct, r.score, r.points, r.accuracy_pct, r.grade, r.max_combo,
            r.perfect, r.great, r.good, r.miss, r.status, r.xp_gained ?? 0, r.achievements ?? [], r.app_version, r.scoring_version, r.played_at,
          ],
        );
      }
    },
    async upsertAchievements(rows) {
      for (const r of rows) await pg.query(`insert into user_achievements (user_id, achievement_key) values ($1,$2) on conflict do nothing`, [r.user_id, r.achievement_key]);
    },
    async upsertDaily(day, chartId, mode) {
      await pg.query(`insert into daily_challenges (day, chart_id, mode) values ($1,$2,$3) on conflict (day) do update set chart_id = excluded.chart_id`, [day, chartId, mode]);
    },
  });

  it('loads cleanly through every constraint, builds leaderboards, and can be applied twice', async () => {
    const seed = buildSeed(catalogue, TODAY);
    const first = await applySeed(seed, target());
    expect(first.players).toBe(12);
    const again = await applySeed(seed, target());
    expect(again).toEqual(first);

    expect(Number((await pg.query<{ n: string }>(`select count(*)::text n from runs`)).rows[0]!.n)).toBe(first.runs);
    expect(Number((await pg.query<{ n: string }>(`select count(*)::text n from profiles`)).rows[0]!.n)).toBe(12);
    const daily = (await pg.query<{ day: string }>(`select day::text from daily_challenges`)).rows;
    expect(daily).toEqual([{ day: '2026-11-25' }]);

    const hash = seed.daily.chartHash;
    const board = (await pg.query<{ rank: string; display_name: string }>(`select rank::text, display_name from get_leaderboard($1, 'performance', 5)`, [hash])).rows;
    expect(board.length).toBeGreaterThan(2);
    expect(board[0]!.rank).toBe('1');
  });
});
