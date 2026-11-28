/**
 * `npm run seed`          fake players, their verified runs, a few achievements and today's daily challenge. DEV ONLY:
 *                         refuses to run unless KEYSTRIKE_SEED=dev is set, and creates auth users with .invalid addresses.
 * `npm run seed:catalogue` only loads the catalogue charts (supabase/seed/catalogue.json). Safe for any project.
 *
 * Both talk to your own Supabase project with the service role key, read from the environment (SUPABASE_URL and
 * SUPABASE_SERVICE_ROLE_KEY, optionally from a .env file at the repo root). Nothing here runs by itself.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { applySeed, buildSeed, type CatalogueChart, type SeedTarget } from './seed-data.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
for (const f of ['.env', '.env.local']) if (existsSync(join(root, f))) process.loadEnvFile(join(root, f));

const fail = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};

function throwIf(error: { message: string } | null, what: string) {
  if (error) throw new Error(`${what}: ${error.message}`);
}

export function supabaseTarget(c: SupabaseClient): SeedTarget {
  return {
    async ensureUser(email) {
      const created = await c.auth.admin.createUser({ email, email_confirm: true });
      if (created.data.user) return created.data.user.id;
      // already there from an earlier run: find it
      for (let page = 1; page < 50; page++) {
        const { data, error } = await c.auth.admin.listUsers({ page, perPage: 200 });
        throwIf(error, 'list users');
        const hit = data.users.find((u) => u.email === email);
        if (hit) return hit.id;
        if (data.users.length < 200) break;
      }
      throw new Error(`could not create or find ${email}: ${created.error?.message}`);
    },
    async chartIds(hashes) {
      const { data, error } = await c.from('charts').select('id, chart_hash').in('chart_hash', hashes);
      throwIf(error, 'read charts');
      return new Map((data ?? []).map((r) => [r.chart_hash as string, r.id as string]));
    },
    async setProfile(userId, p) {
      throwIf((await c.from('profiles').update(p).eq('id', userId)).error, 'update profile');
    },
    async upsertRuns(rows) {
      throwIf((await c.from('runs').upsert(rows, { onConflict: 'user_id,client_run_id' })).error, 'upsert runs');
    },
    async upsertAchievements(rows) {
      if (rows.length) throwIf((await c.from('user_achievements').upsert(rows, { onConflict: 'user_id,achievement_key', ignoreDuplicates: true })).error, 'upsert achievements');
    },
    async upsertDaily(day, chartId, mode) {
      throwIf((await c.from('daily_challenges').upsert({ day, chart_id: chartId, mode }, { onConflict: 'day' })).error, 'upsert daily challenge');
    },
  };
}

export async function loadCatalogue(c: SupabaseClient, rows: (CatalogueChart & { hand: string })[]) {
  throwIf(
    (
      await c.from('charts').upsert(
        rows.map((r) => ({ chart_hash: r.chart_hash, hand: r.hand, note_count: r.note_count, duration_ms: r.duration_ms, difficulty: r.difficulty, is_catalogue: true, catalogue_title: r.catalogue_title })),
        { onConflict: 'chart_hash' },
      )
    ).error,
    'upsert catalogue',
  );
}

async function main() {
  const catalogueOnly = process.argv.includes('--catalogue-only');
  if (!catalogueOnly && process.env.KEYSTRIKE_SEED !== 'dev') {
    fail('Refusing to seed fake players: set KEYSTRIKE_SEED=dev (and point SUPABASE_URL at a development project). Use `npm run seed:catalogue` for the real catalogue only.');
  }
  const url = process.env.SUPABASE_URL ?? fail('SUPABASE_URL is not set (see .env.example).');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? fail('SUPABASE_SERVICE_ROLE_KEY is not set (see .env.example).');
  const file = join(root, 'supabase', 'seed', 'catalogue.json');
  if (!existsSync(file)) fail('supabase/seed/catalogue.json is missing: run `npm run gen:catalogue` first.');
  const catalogue = JSON.parse(readFileSync(file, 'utf8')) as (CatalogueChart & { hand: string })[];

  const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  await loadCatalogue(c, catalogue);
  console.log(`catalogue: ${catalogue.length} charts loaded into ${new URL(url).host}`);
  if (catalogueOnly) return;

  const result = await applySeed(buildSeed(catalogue), supabaseTarget(c));
  console.log(`seeded ${result.players} fake players with ${result.runs} verified runs, and today's daily challenge`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e: unknown) => fail(`seed failed: ${e instanceof Error ? e.message : 'unknown error'}`));
}
