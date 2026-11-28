-- Migration 6: scheduled jobs. Needs pg_cron and pg_net (both available on Supabase), so the PGlite tests skip this file.
-- All times are UTC.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- 00:05 pick today's and tomorrow's daily challenge from the catalogue (least recently used first; see ensure_daily_challenges)
select cron.schedule('daily-challenge', '5 0 * * *', $$ select ensure_daily_challenges(); $$);

-- 03:00 drop rejected runs older than 30 days (rejected runs never get a replay object)
select cron.schedule('purge-rejected-runs', '0 3 * * *', $$
  delete from runs where status = 'rejected' and created_at < now() - interval '30 days';
$$);

-- hourly: forget rate limit windows older than a day
select cron.schedule('purge-rate-limits', '17 * * * *', $$
  delete from rate_limits where window_start < now() - interval '1 day';
$$);

-- 03:30 ask the cleanup-replays Edge Function to remove replay objects that no run references.
-- It needs two Vault secrets (create them once, in the SQL editor):
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<service role key>', 'service_role_key');
select cron.schedule('cleanup-replays', '30 3 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/cleanup-replays',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);

-- dead-letter view: job runs from the last 7 days that did not succeed (dashboard / service role only)
create or replace view failed_jobs with (security_invoker = true) as
  select j.jobid, j.jobname, d.runid, d.status, d.return_message, d.start_time, d.end_time
  from cron.job_run_details d
  left join cron.job j on j.jobid = d.jobid
  where d.status <> 'succeeded' and d.start_time > now() - interval '7 days'
  order by d.start_time desc;
revoke all on failed_jobs from public, anon, authenticated;
grant select on failed_jobs to service_role;
