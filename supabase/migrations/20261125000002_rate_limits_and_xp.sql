-- Migration 2: rate limiting and the level curve.

-- ---------------------------------------------------------------- rate limits
-- Fixed-window counters. Keys are opaque (the functions hash IP addresses before using them). Old windows are purged by cron.
create table rate_limits (
  key           text not null,
  window_start  timestamptz not null,
  hits          int not null default 0,
  primary key (key, window_start)
);
alter table rate_limits enable row level security;   -- no policies: service role only
revoke all on rate_limits from anon, authenticated;

-- Counts one hit and answers whether it is within p_max for the current window of p_window_seconds.
create or replace function hit_rate_limit(p_key text, p_max int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  w timestamptz;
  n int;
begin
  if p_window_seconds < 1 or p_max < 0 then raise exception 'bad rate limit arguments'; end if;
  w := to_timestamp(floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds);
  insert into rate_limits as r (key, window_start, hits) values (p_key, w, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits into n;
  return n <= p_max;
end $$;
revoke all on function hit_rate_limit(text, int, int) from public, anon, authenticated;
grant execute on function hit_rate_limit(text, int, int) to service_role;

-- ---------------------------------------------------------------- levels
-- Same curve as app/src/core/web/player.ts: going from level n to n+1 costs 100 + 50 * (n - 1) XP.
create or replace function level_for_xp(p_xp bigint) returns int
language plpgsql immutable set search_path = public as $$
declare
  lvl int := 1;
  left_xp bigint := greatest(0, p_xp);
begin
  while left_xp >= 100 + 50 * (lvl - 1) loop
    left_xp := left_xp - (100 + 50 * (lvl - 1));
    lvl := lvl + 1;
  end loop;
  return lvl;
end $$;
grant execute on function level_for_xp(bigint) to anon, authenticated, service_role;
