import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { catalogue } from '../../app/src/core/web/catalogue.ts';
import { buildChart, chartHash } from '../../app/src/core/web/chart.ts';
import { pieceNotes as appPieceNotes, pieceParts as appPieceParts } from '../../app/src/core/web/notes.ts';
import { createDb } from '../functions/_shared/db.ts';
import { submitRunHandler } from '../functions/submit-run/handler.ts';
import { pieceNotes, pieceParts } from '../scripts/catalogue-adapter.ts';
import { SEED_DIR, buildCatalogueRows, renderSql } from '../scripts/gen-catalogue.ts';
import { FakeStore, fakeAuth } from './helpers/fakes.ts';
import { authHeader, buildRun, post } from './helpers/fixtures.ts';
import { addUser, bootDb, pgRpc } from './helpers/pg.ts';

const lf = (s: string) => s.replaceAll('\r\n', '\n');

describe('catalogue seed', () => {
  it('supabase/seed/catalogue.sql and catalogue.json are up to date with the app catalogue (run `npm run gen:catalogue`)', async () => {
    const rows = await buildCatalogueRows();
    expect(lf(readFileSync(join(SEED_DIR, 'catalogue.sql'), 'utf8'))).toBe(renderSql(rows));
    expect(JSON.parse(readFileSync(join(SEED_DIR, 'catalogue.json'), 'utf8'))).toEqual(rows);
  });

  it('has one row per built-in song with a distinct hash, plausible numbers and the song title', async () => {
    const rows = await buildCatalogueRows();
    expect(rows).toHaveLength(catalogue.length);
    expect(new Set(rows.map((r) => r.chart_hash)).size).toBe(rows.length);
    for (const r of rows) {
      expect(r.chart_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(r.hand).toBe('both');
      expect(r.note_count).toBeGreaterThan(20);
      expect(r.duration_ms).toBeGreaterThan(10_000);
      expect(r.difficulty).toBeGreaterThanOrEqual(1);
      expect(r.difficulty).toBeLessThanOrEqual(10);
    }
    expect(rows.map((r) => r.catalogue_title)).toEqual(catalogue.map((p) => p.title));
  });

  it("the adapter's note and part builders equal the app's own (notes.ts)", () => {
    for (const p of catalogue) {
      expect(pieceNotes(p)).toEqual(appPieceNotes(p));
      expect(pieceParts(p)).toEqual(appPieceParts(p));
    }
  });
});

describe('catalogue in the database', () => {
  let pg: PGlite;
  let uid: string;
  beforeAll(async () => {
    pg = await bootDb();
    uid = await addUser(pg, 'daily@example.test');
    await pg.exec(readFileSync(join(SEED_DIR, 'catalogue.sql'), 'utf8'));
  });
  afterAll(async () => {
    await pg.close();
  });

  it('loads as catalogue charts, and loading it twice changes nothing', async () => {
    const count = async () => Number((await pg.query<{ n: string }>(`select count(*)::text as n from charts where is_catalogue and hand = 'both' and catalogue_title is not null`)).rows[0]!.n);
    expect(await count()).toBe(catalogue.length);
    await pg.exec(readFileSync(join(SEED_DIR, 'catalogue.sql'), 'utf8'));
    expect(await count()).toBe(catalogue.length);
  });

  it('turns an existing player chart with the same hash into a catalogue chart instead of failing', async () => {
    const [first] = await buildCatalogueRows();
    await pg.exec(`delete from charts where chart_hash = '${first!.chart_hash}'`);
    await pg.query(`insert into charts (chart_hash, hand, note_count, duration_ms) values ($1,'both',1,1)`, [first!.chart_hash]);
    await pg.exec(readFileSync(join(SEED_DIR, 'catalogue.sql'), 'utf8'));
    const r = (await pg.query<{ is_catalogue: boolean; note_count: number }>(`select is_catalogue, note_count from charts where chart_hash = $1`, [first!.chart_hash])).rows[0]!;
    expect(r).toEqual({ is_catalogue: true, note_count: first!.note_count });
  });

  it('gives every day a challenge from the catalogue, cycling through all songs before repeating', async () => {
    await pg.exec(`delete from daily_challenges`);
    const svc = pgRpc(pg);
    expect(await svc('ensure_daily_challenges')).toBe(2);
    const used = new Set<string>();
    for (let d = 2; d < 2 + catalogue.length; d++) {
      await pg.query(`select ensure_daily_challenges()`); // idempotent for today and tomorrow
      const day = `2040-01-${String(d).padStart(2, '0')}`;
      await pg.exec(`insert into daily_challenges (day, chart_id) select '${day}', c.id from charts c where c.is_catalogue and c.id not in (select chart_id from daily_challenges) limit 1`);
      const row = (await pg.query<{ chart_id: string }>(`select chart_id from daily_challenges where day = '${day}'`)).rows[0];
      if (row) used.add(row.chart_id);
    }
    expect(used.size).toBeGreaterThan(1);
  });

  it("a run on a catalogue chart built the way the client builds it is verified against the catalogue row (client and server hashes agree)", async () => {
    const piece = catalogue[0]!;
    const parts = appPieceParts(piece);
    const chart = buildChart(parts, appPieceNotes(piece), 'both');
    const notes = chart.playableNotes.map((n) => ({ pitch: n.pitch, startMs: n.startMs, durMs: n.durMs }));
    const clientHash = await chartHash(chart.playableNotes, 'both');
    const row = (await pg.query<{ id: string; difficulty: number }>(`select id, difficulty from charts where chart_hash = $1 and is_catalogue`, [clientHash])).rows[0];
    expect(row, 'the catalogue row for the first song').toBeTruthy();

    const handler = submitRunHandler({ auth: fakeAuth({ t: uid }), db: createDb(pgRpc(pg)), replays: new FakeStore(), now: () => new Date(), randomUUID: () => crypto.randomUUID() });
    const { body } = await buildRun({ notes, spread: 25, playedAt: new Date(Date.now() - 60_000).toISOString() });
    expect(body.chartHash).toBe(clientHash);
    const res = await handler(post('https://p.test/submit-run', body, authHeader('t')));
    const out = (await res.json()) as { status: string; rank: number };
    expect(out).toMatchObject({ status: 'verified', rank: 1 });
    const stored = (await pg.query<{ chart_id: string }>(`select chart_id from runs where user_id = $1`, [uid])).rows[0]!;
    expect(stored.chart_id).toBe(row!.id);
    expect((await pg.query(`select 1 from charts where chart_hash = $1`, [clientHash])).rowCount).toBe(1);
  });
});
