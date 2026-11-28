/**
 * PGlite harness: a real Postgres (in WASM) with stubs for what Supabase provides (auth schema, roles, storage schema),
 * then the project's migrations applied in order. pg_cron / pg_net migrations are skipped (no such extensions in PGlite).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const here = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(here, '..', '..', 'migrations');

/** Migrations that need extensions PGlite does not have. */
export const SKIPPED_MIGRATIONS = [/_cron\.sql$/];

export const STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  email_confirmed_at timestamptz default now(),   -- null until the address is confirmed, like Supabase
  created_at timestamptz not null default now()
);
-- same behaviour as Supabase's auth.uid(): the sub claim of the request's JWT
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text not null,
  owner uuid,
  created_at timestamptz not null default now()
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:greatest(cardinality(string_to_array(name, '/')) - 1, 0)]
$$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;

-- what Supabase does for every project: new objects in public are open to the API roles (RLS and revokes then narrow them)
grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql') && !SKIPPED_MIGRATIONS.some((re) => re.test(f)))
    .sort();
}

export async function bootDb(): Promise<PGlite> {
  const pg = new PGlite();
  await pg.exec(STUB);
  for (const f of migrationFiles()) {
    try {
      await pg.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));
    } catch (e) {
      throw new Error(`migration ${f} failed: ${(e as Error).message}`);
    }
  }
  return pg;
}

export type Role = 'anon' | 'authenticated' | 'service_role';

/** Runs `fn` as an API role. `uid` becomes auth.uid(). Always resets afterwards, even when `fn` throws. */
export async function as<T>(pg: PGlite, role: Role, uid: string | null, fn: () => Promise<T>): Promise<T> {
  await pg.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await pg.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await pg.exec('reset role');
    await pg.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}

export async function addUser(pg: PGlite, email: string): Promise<string> {
  const r = await pg.query<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [email]);
  return r.rows[0]!.id;
}

/** Parameter types of the service-role functions, so the PGlite rpc can cast named arguments like PostgREST does. */
const SIGNATURES: Record<string, Record<string, string>> = {
  hit_rate_limit: { p_key: 'text', p_max: 'int', p_window_seconds: 'int' },
  upsert_chart: { p_hash: 'text', p_hand: 'text', p_note_count: 'int', p_duration_ms: 'int' },
  get_run_result: { p_user: 'uuid', p_client_run_id: 'uuid' },
  run_context: { p_user: 'uuid', p_chart_id: 'uuid', p_mode: 'text', p_played_at: 'timestamptz' },
  record_run: { p_run: 'jsonb', p_xp: 'int', p_achievements: 'text[]' },
  link_steam: { p_user: 'uuid', p_steam_id: 'text' },
  replay_paths_in_use: { p_paths: 'text[]' },
  ensure_daily_challenges: {},
};

/** An `rpc(name, args)` backed by PGlite, executed as the service role (what the Edge Functions use). */
export function pgRpc(pg: PGlite) {
  return async (name: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    const sig = SIGNATURES[name];
    if (!sig) throw new Error(`no test signature for rpc ${name}`);
    const keys = Object.keys(args);
    const params = keys.map((k) => {
      const v = args[k];
      return sig[k] === 'jsonb' ? JSON.stringify(v) : v;
    });
    const list = keys.map((k, i) => `${k} => $${i + 1}::${sig[k]}`).join(', ');
    return as(pg, 'service_role', null, async () => {
      const r = await pg.query<{ r: unknown }>(`select ${name}(${list}) as r`, params);
      return r.rows[0]?.r ?? null;
    });
  };
}
