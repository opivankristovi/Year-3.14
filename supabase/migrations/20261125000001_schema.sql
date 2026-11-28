-- Year-3.14 server database (Postgres on Supabase). Migration 1: tables, row level security, grants, triggers.
-- Holds only what must be shared: accounts, verified runs (leaderboards), achievements, daily challenges and
-- entitlements. Never song files: charts are identified by hash. Writes to runs, entitlements and achievements happen
-- only in Edge Functions with the service role (they re-score / verify first).
-- Times: timestamptz, UTC. Money: integer cents + currency.
-- Ported from supabase/migrations; pg_cron lives in migration 6 so this file runs on plain Postgres (the PGlite tests).

-- Supabase grants every new table to anon / authenticated / service_role by default. Everything below revokes what is not
-- meant to be reachable, so the access rules do not depend on RLS alone.

create or replace function set_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;

-- ---------------------------------------------------------------- profiles
create table profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 3 and 24),
  steam_id      text unique,                       -- set by steam-link after ticket verification
  xp            bigint not null default 0 check (xp >= 0),
  level         int not null default 1 check (level >= 1),
  country       text check (country ~ '^[A-Z]{2}$'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index profiles_display_name_ci on profiles (lower(display_name));
create trigger profiles_updated before update on profiles for each row execute function set_updated_at();

alter table profiles enable row level security;
create policy profiles_read_all   on profiles for select using (true);
create policy profiles_update_own on profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- a profile is created with every new auth user (placeholder name, renamed in S24)
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name)
  values (new.id, 'player_' || substr(replace(new.id::text, '-', ''), 1, 12));
  return new;
end $$;
revoke all on function handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- xp, level and steam_id may only change through Edge Functions; a player may only rename and set a country.
revoke insert, update, delete on profiles from anon, authenticated;
grant select on profiles to anon, authenticated;
grant update (display_name, country) on profiles to authenticated;

-- ---------------------------------------------------------------- charts
-- One row per distinct playable note sequence. No file, no copyrighted content.
create table charts (
  id            uuid primary key default gen_random_uuid(),
  chart_hash    text not null unique check (chart_hash ~ '^[0-9a-f]{64}$'),
  hand          text not null check (hand in ('left','right','both')),   -- the hand setup baked into the hash
  note_count    int not null check (note_count > 0),
  duration_ms   int not null check (duration_ms > 0),
  difficulty    real check (difficulty between 1 and 10),
  is_catalogue  boolean not null default false,    -- shipped public-domain song (eligible for daily challenge)
  catalogue_title text,                            -- only for is_catalogue rows; user charts show the viewer's local title
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (is_catalogue or catalogue_title is null)
);
create trigger charts_updated before update on charts for each row execute function set_updated_at();
alter table charts enable row level security;
create policy charts_read_all on charts for select using (true);
revoke insert, update, delete on charts from anon, authenticated;
grant select on charts to anon, authenticated;

-- ---------------------------------------------------------------- runs
create table runs (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references profiles(id) on delete cascade,
  chart_id        uuid not null references charts(id) on delete restrict,
  client_run_id   uuid not null,                   -- local play_sessions.id: makes uploads idempotent
  mode            text not null check (mode in ('rhythm','performance')),   -- melody (wait) mode is not ranked
  speed_pct       int not null check (speed_pct between 10 and 200),
  score           int not null check (score between 0 and 100),
  points          int not null check (points >= 0),          -- fine-grained tiebreak score
  accuracy_pct    numeric(5,2) not null check (accuracy_pct between 0 and 100),
  grade           text not null check (grade in ('S','A','B','C','D')),
  max_combo       int not null check (max_combo >= 0),
  perfect         int not null default 0,
  great           int not null default 0,
  good            int not null default 0,
  miss            int not null default 0,
  status          text not null default 'pending' check (status in ('pending','verified','rejected','flagged')),
  reject_reason   text,                            -- why a run was rejected or flagged
  replay_path     text,                            -- object name in bucket 'replays': <user_id>/<run_id>.json.gz
  xp_gained       int not null default 0 check (xp_gained >= 0),   -- stored so a repeated upload returns the same result
  achievements    text[] not null default '{}',                    -- keys unlocked by this run (same reason)
  app_version     text not null,
  scoring_version int not null,                    -- re-score when the engine changes
  played_at       timestamptz not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, client_run_id)
);
create index runs_user_idx on runs (user_id, played_at desc);
create index runs_chart_idx on runs (chart_id);
create index runs_board_idx on runs (chart_id, mode, points desc, played_at)
  where status = 'verified' and speed_pct = 100;
create index runs_replay_idx on runs (replay_path) where replay_path is not null;
create trigger runs_updated before update on runs for each row execute function set_updated_at();

alter table runs enable row level security;
-- anyone reads verified runs; a player also sees their own pending / rejected / flagged runs
create policy runs_read_verified on runs for select using (status = 'verified' or user_id = (select auth.uid()));
-- no insert/update/delete policies: only the Edge Functions (service role) write.
revoke insert, update, delete on runs from anon, authenticated;
grant select on runs to anon, authenticated;

-- leaderboard: best verified full-speed run per player per chart+mode. Flagged, rejected and pending runs never appear.
create or replace function get_leaderboard(p_chart_hash text, p_mode text, p_limit int default 50, p_offset int default 0)
returns table (rank bigint, user_id uuid, display_name text, points int, score int, grade text,
               accuracy_pct numeric, max_combo int, played_at timestamptz)
language sql stable security invoker set search_path = public as $$
  with best as (
    select distinct on (r.user_id) r.*
    from runs r join charts c on c.id = r.chart_id
    where c.chart_hash = p_chart_hash and r.mode = p_mode
      and r.status = 'verified' and r.speed_pct = 100
    order by r.user_id, r.points desc, r.played_at asc
  )
  select rank() over (order by b.points desc, b.played_at asc), b.user_id, p.display_name,
         b.points, b.score, b.grade, b.accuracy_pct, b.max_combo, b.played_at
  from best b join profiles p on p.id = b.user_id
  order by 1
  limit greatest(0, least(p_limit, 100)) offset greatest(0, p_offset);
$$;
grant execute on function get_leaderboard(text, text, int, int) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- achievements
create table achievements (
  key          text primary key check (key ~ '^[a-z0-9_]{3,48}$'),   -- same keys as Steam and the client
  title        text not null,
  description  text not null,
  xp_reward    int not null default 0 check (xp_reward >= 0),
  hidden       boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger achievements_updated before update on achievements for each row execute function set_updated_at();
alter table achievements enable row level security;
create policy achievements_read_all on achievements for select using (true);
revoke insert, update, delete on achievements from anon, authenticated;
grant select on achievements to anon, authenticated;

create table user_achievements (
  user_id          uuid not null references profiles(id) on delete cascade,
  achievement_key  text not null references achievements(key) on delete cascade,
  run_id           uuid references runs(id) on delete set null,
  unlocked_at      timestamptz not null default now(),
  primary key (user_id, achievement_key)
);
create index user_achievements_key_idx on user_achievements (achievement_key);
create index user_achievements_run_idx on user_achievements (run_id);
alter table user_achievements enable row level security;
create policy user_achievements_read_all on user_achievements for select using (true);
revoke insert, update, delete on user_achievements from anon, authenticated;
grant select on user_achievements to anon, authenticated;

-- ---------------------------------------------------------------- daily challenge
create table daily_challenges (
  id          uuid primary key default gen_random_uuid(),
  day         date not null unique,                -- UTC day
  chart_id    uuid not null references charts(id) on delete restrict,
  mode        text not null default 'performance' check (mode in ('rhythm','performance')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index daily_challenges_chart_idx on daily_challenges (chart_id);
create trigger daily_challenges_updated before update on daily_challenges for each row execute function set_updated_at();
alter table daily_challenges enable row level security;
create policy daily_read_all on daily_challenges for select using (true);
revoke insert, update, delete on daily_challenges from anon, authenticated;
grant select on daily_challenges to anon, authenticated;

-- only catalogue charts may be a daily challenge (everyone owns them)
create or replace function check_daily_is_catalogue() returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from charts where id = new.chart_id and is_catalogue) then
    raise exception 'daily challenge must use a catalogue chart';
  end if;
  return new;
end $$;
create trigger daily_catalogue_only before insert or update on daily_challenges
  for each row execute function check_daily_is_catalogue();

-- ---------------------------------------------------------------- entitlements (direct sales)
create table entitlements (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid references profiles(id) on delete set null,   -- optional: a key works without an account
  store           text not null check (store in ('lemonsqueezy','steam')),
  external_order_id text not null,
  license_key_hash text,                           -- sha256; the key itself lives in Lemon Squeezy
  status          text not null default 'active' check (status in ('active','refunded','revoked')),
  amount_cents    int not null check (amount_cents >= 0),
  currency        char(3) not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (store, external_order_id)
);
create index entitlements_user_idx on entitlements (user_id);
create index entitlements_key_idx on entitlements (license_key_hash);
create trigger entitlements_updated before update on entitlements for each row execute function set_updated_at();
alter table entitlements enable row level security;
create policy entitlements_read_own on entitlements for select to authenticated using (user_id = (select auth.uid()));
revoke all on entitlements from anon;
revoke insert, update, delete on entitlements from authenticated;
grant select on entitlements to authenticated;

-- ---------------------------------------------------------------- webhook idempotency
create table webhook_events (
  id            uuid primary key default gen_random_uuid(),
  provider      text not null check (provider in ('lemonsqueezy')),
  event_id      text not null,
  event_type    text not null,
  payload       jsonb not null,
  processed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (provider, event_id)
);
create trigger webhook_events_updated before update on webhook_events for each row execute function set_updated_at();
alter table webhook_events enable row level security;   -- no policies: service role only
revoke all on webhook_events from anon, authenticated;

-- ---------------------------------------------------------------- reports (cheating / names)
create table reports (
  id            uuid primary key default gen_random_uuid(),
  reporter_id   uuid not null references profiles(id) on delete cascade,
  target_run_id uuid references runs(id) on delete cascade,
  target_user_id uuid references profiles(id) on delete cascade,
  reason        text not null check (reason in ('cheating','offensive_name','other')),
  note          text check (char_length(note) <= 500),
  status        text not null default 'open' check (status in ('open','actioned','dismissed')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (target_run_id is not null or target_user_id is not null)
);
create index reports_reporter_idx on reports (reporter_id);
create index reports_run_idx on reports (target_run_id);
create index reports_user_idx on reports (target_user_id);
create index reports_open_idx on reports (created_at) where status = 'open';
create trigger reports_updated before update on reports for each row execute function set_updated_at();
alter table reports enable row level security;
create policy reports_insert_own on reports for insert to authenticated
  with check (reporter_id = (select auth.uid()) and status = 'open');
create policy reports_read_own on reports for select to authenticated
  using (reporter_id = (select auth.uid()));
revoke all on reports from anon;
revoke insert, update, delete on reports from authenticated;
grant select, insert (reporter_id, target_run_id, target_user_id, reason, note) on reports to authenticated;
