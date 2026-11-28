-- Migration 5: server-side functions called by the Edge Functions through the service role.
-- Keeping this logic in SQL makes it atomic (a run, its XP and its achievements are one transaction) and testable in PGlite.
-- Every function here is service role only (revoked from public, anon and authenticated).

-- ---------------------------------------------------------------- charts
-- Creates the chart row for a verified hash if it is new (never touches an existing row, so a player cannot alter a
-- catalogue chart) and returns it.
create or replace function upsert_chart(p_hash text, p_hand text, p_note_count int, p_duration_ms int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c charts;
begin
  insert into charts (chart_hash, hand, note_count, duration_ms)
  values (p_hash, p_hand, p_note_count, p_duration_ms)
  on conflict (chart_hash) do nothing;
  select * into c from charts where chart_hash = p_hash;
  return jsonb_build_object('id', c.id, 'difficulty', c.difficulty, 'is_catalogue', c.is_catalogue, 'hand', c.hand);
end $$;

-- ---------------------------------------------------------------- ranks
-- A player's place on the full-speed board of a chart + mode (null if they have no verified full-speed run).
create or replace function board_rank(p_chart_id uuid, p_mode text, p_user uuid)
returns bigint language sql stable security definer set search_path = public as $$
  with best as (
    select distinct on (user_id) user_id, points, played_at
    from runs
    where chart_id = p_chart_id and mode = p_mode and status = 'verified' and speed_pct = 100
    order by user_id, points desc, played_at asc
  )
  select (select count(*) from best o where o.points > me.points or (o.points = me.points and o.played_at < me.played_at)) + 1
  from best me where me.user_id = p_user;
$$;

-- ---------------------------------------------------------------- run results
-- The stored result of a run, in the shape submit-run returns. Null when there is no such run.
create or replace function get_run_result(p_user uuid, p_client_run_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'run_id', r.id,
    'status', r.status,
    'reason', r.reject_reason,
    'rank', case when r.status = 'verified' and r.speed_pct = 100 then board_rank(r.chart_id, r.mode, r.user_id) end,
    'xp_gained', r.xp_gained,
    'level', (select p.level from profiles p where p.id = r.user_id),
    'achievements', to_jsonb(r.achievements))
  from runs r
  where r.user_id = p_user and r.client_run_id = p_client_run_id;
$$;

-- What the function needs to know about a player's history on a chart to award XP and achievements.
create or replace function run_context(p_user uuid, p_chart_id uuid, p_mode text, p_played_at timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'best_score',      (select max(score) from runs where user_id = p_user and chart_id = p_chart_id and mode = p_mode and status = 'verified'),
    'prior_clear',     exists (select 1 from runs where user_id = p_user and chart_id = p_chart_id and status = 'verified'),
    'distinct_charts', (select count(distinct chart_id) from runs where user_id = p_user and status = 'verified'),
    'is_daily',        exists (select 1 from daily_challenges d
                               where d.day = (p_played_at at time zone 'utc')::date and d.chart_id = p_chart_id and d.mode = p_mode));
$$;

-- Inserts a run and, for a verified one, awards XP and achievements in the same transaction. Idempotent on
-- (user_id, client_run_id): a repeat changes nothing and returns the stored result with "inserted": false.
-- p_run carries the columns of runs (id, user_id, chart_id, client_run_id, mode, speed_pct, score, points, accuracy_pct,
-- grade, max_combo, perfect, great, good, miss, status, reject_reason, replay_path, app_version, scoring_version, played_at).
create or replace function record_run(p_run jsonb, p_xp int, p_achievements text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r runs;
  new_id uuid;
  ach text[] := '{}';
  reward int := 0;
  gained int := 0;
begin
  r := jsonb_populate_record(null::runs, p_run);
  insert into runs (id, user_id, chart_id, client_run_id, mode, speed_pct, score, points, accuracy_pct, grade, max_combo,
                    perfect, great, good, miss, status, reject_reason, replay_path, app_version, scoring_version, played_at)
  values (coalesce(r.id, gen_random_uuid()), r.user_id, r.chart_id, r.client_run_id, r.mode, r.speed_pct, r.score, r.points,
          r.accuracy_pct, r.grade, r.max_combo, r.perfect, r.great, r.good, r.miss, r.status, r.reject_reason, r.replay_path,
          r.app_version, r.scoring_version, r.played_at)
  on conflict (user_id, client_run_id) do nothing
  returning id into new_id;

  if new_id is null then
    return get_run_result(r.user_id, r.client_run_id) || jsonb_build_object('inserted', false);
  end if;

  if r.status = 'verified' then
    with ins as (
      insert into user_achievements (user_id, achievement_key, run_id)
      select r.user_id, a.key, new_id from achievements a where a.key = any (p_achievements)
      on conflict do nothing
      returning achievement_key
    )
    select coalesce(array_agg(i.achievement_key order by i.achievement_key), '{}'),
           coalesce(sum(a.xp_reward), 0)::int
    into ach, reward
    from ins i join achievements a on a.key = i.achievement_key;

    gained := greatest(0, p_xp) + reward;
    update profiles set xp = xp + gained, level = level_for_xp(xp + gained) where id = r.user_id;
    update runs set xp_gained = gained, achievements = ach where id = new_id;
  end if;

  return get_run_result(r.user_id, r.client_run_id) || jsonb_build_object('inserted', true);
end $$;

-- ---------------------------------------------------------------- Lemon Squeezy: webhooks and licence keys
-- First sight of a webhook event: 'new' (inserted), 'retry' (seen but not finished) or 'done' (finished: do nothing).
create or replace function webhook_begin(p_event_id text, p_type text, p_payload jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare done timestamptz; ins uuid;
begin
  insert into webhook_events (provider, event_id, event_type, payload)
  values ('lemonsqueezy', p_event_id, p_type, p_payload)
  on conflict (provider, event_id) do nothing
  returning id into ins;
  if ins is not null then return 'new'; end if;
  select processed_at into done from webhook_events where provider = 'lemonsqueezy' and event_id = p_event_id;
  return case when done is null then 'retry' else 'done' end;
end $$;

create or replace function webhook_done(p_event_id text) returns void
language sql security definer set search_path = public as $$
  update webhook_events set processed_at = now() where provider = 'lemonsqueezy' and event_id = p_event_id;
$$;

-- order_created: the entitlement exists and is active. Never changes the status of an existing row (an out-of-order
-- refund must not be undone). A user id that is not a real profile is ignored.
create or replace function entitlement_from_order(p_order_id text, p_user uuid, p_amount_cents int, p_currency text, p_key_hash text)
returns void language sql security definer set search_path = public as $$
  insert into entitlements (user_id, store, external_order_id, license_key_hash, amount_cents, currency)
  values ((select id from profiles where id = p_user), 'lemonsqueezy', p_order_id, p_key_hash, greatest(0, p_amount_cents), upper(p_currency))
  on conflict (store, external_order_id) do update
    set amount_cents = excluded.amount_cents,
        currency = excluded.currency,
        user_id = coalesce(entitlements.user_id, excluded.user_id),
        license_key_hash = coalesce(entitlements.license_key_hash, excluded.license_key_hash);
$$;

-- order_refunded / key disabled: returns how many entitlements changed (0 = the order is not known yet).
create or replace function entitlement_set_status(p_order_id text, p_status text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update entitlements set status = p_status where store = 'lemonsqueezy' and external_order_id = p_order_id;
  get diagnostics n = row_count;
  return n;
end $$;

-- license_key_updated: remember the key's hash (and optionally change the status). Returns 0 when the order is unknown.
create or replace function entitlement_set_key(p_order_id text, p_key_hash text, p_status text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update entitlements
    set license_key_hash = p_key_hash, status = coalesce(p_status, status)
    where store = 'lemonsqueezy' and external_order_id = p_order_id;
  get diagnostics n = row_count;
  return n;
end $$;

-- A successful licence activation: make sure an entitlement exists for the order (the webhook may not have arrived yet,
-- so the amount is unknown: 0 XXX until order_created fills it in), link a signed-in user, return the current status.
create or replace function entitlement_register_key(p_order_id text, p_key_hash text, p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare s text;
begin
  insert into entitlements (user_id, store, external_order_id, license_key_hash, amount_cents, currency)
  values ((select id from profiles where id = p_user), 'lemonsqueezy', p_order_id, p_key_hash, 0, 'XXX')
  on conflict (store, external_order_id) do update
    set license_key_hash = coalesce(entitlements.license_key_hash, excluded.license_key_hash),
        user_id = coalesce(entitlements.user_id, excluded.user_id)
  returning status into s;
  return s;
end $$;

create or replace function entitlement_status(p_order_id text) returns text
language sql stable security definer set search_path = public as $$
  select status from entitlements where store = 'lemonsqueezy' and external_order_id = p_order_id;
$$;

-- ---------------------------------------------------------------- Steam
-- 'ok' or 'conflict' (that Steam ID belongs to another account).
create or replace function link_steam(p_user uuid, p_steam_id text) returns text
language plpgsql security definer set search_path = public as $$
begin
  update profiles set steam_id = p_steam_id where id = p_user;
  return 'ok';
exception when unique_violation then
  return 'conflict';
end $$;

-- ---------------------------------------------------------------- replay housekeeping
-- Which of these object names are referenced by a run.
create or replace function replay_paths_in_use(p_paths text[]) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct replay_path), '{}') from runs where replay_path = any (p_paths);
$$;

-- ---------------------------------------------------------------- daily challenge
-- Makes sure today's and tomorrow's UTC days have a challenge. Picks the catalogue chart used least recently (random among
-- the never-used), so a short catalogue cycles instead of running dry. Does nothing while there is no catalogue chart.
create or replace function ensure_daily_challenges() returns int
language plpgsql security definer set search_path = public as $$
declare
  d date;
  today date := (now() at time zone 'utc')::date;
  made int := 0;
  pick uuid;
begin
  foreach d in array array[today, today + 1] loop
    continue when exists (select 1 from daily_challenges where day = d);
    select c.id into pick
    from charts c
    where c.is_catalogue and c.hand = 'both'
    order by (select max(x.day) from daily_challenges x where x.chart_id = c.id) nulls first, random()
    limit 1;
    if pick is not null then
      insert into daily_challenges (day, chart_id) values (d, pick) on conflict (day) do nothing;
      made := made + 1;
    end if;
  end loop;
  return made;
end $$;

-- ---------------------------------------------------------------- access
revoke all on function upsert_chart(text, text, int, int) from public, anon, authenticated;
revoke all on function board_rank(uuid, text, uuid) from public, anon, authenticated;
revoke all on function get_run_result(uuid, uuid) from public, anon, authenticated;
revoke all on function run_context(uuid, uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function record_run(jsonb, int, text[]) from public, anon, authenticated;
revoke all on function webhook_begin(text, text, jsonb) from public, anon, authenticated;
revoke all on function webhook_done(text) from public, anon, authenticated;
revoke all on function entitlement_from_order(text, uuid, int, text, text) from public, anon, authenticated;
revoke all on function entitlement_set_status(text, text) from public, anon, authenticated;
revoke all on function entitlement_set_key(text, text, text) from public, anon, authenticated;
revoke all on function entitlement_register_key(text, text, uuid) from public, anon, authenticated;
revoke all on function entitlement_status(text) from public, anon, authenticated;
revoke all on function link_steam(uuid, text) from public, anon, authenticated;
revoke all on function replay_paths_in_use(text[]) from public, anon, authenticated;
revoke all on function ensure_daily_challenges() from public, anon, authenticated;

grant execute on function upsert_chart(text, text, int, int) to service_role;
grant execute on function board_rank(uuid, text, uuid) to service_role;
grant execute on function get_run_result(uuid, uuid) to service_role;
grant execute on function run_context(uuid, uuid, text, timestamptz) to service_role;
grant execute on function record_run(jsonb, int, text[]) to service_role;
grant execute on function webhook_begin(text, text, jsonb) to service_role;
grant execute on function webhook_done(text) to service_role;
grant execute on function entitlement_from_order(text, uuid, int, text, text) to service_role;
grant execute on function entitlement_set_status(text, text) to service_role;
grant execute on function entitlement_set_key(text, text, text) to service_role;
grant execute on function entitlement_register_key(text, text, uuid) to service_role;
grant execute on function entitlement_status(text) to service_role;
grant execute on function link_steam(uuid, text) to service_role;
grant execute on function replay_paths_in_use(text[]) to service_role;
grant execute on function ensure_daily_challenges() to service_role;
