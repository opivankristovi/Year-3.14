-- Migration 3: the private 'replays' bucket and its access rules.
-- Objects are named <user_id>/<run_id>.json.gz (gzipped input log: key events only, never song notes).
-- A player may read their own objects (for disputes and data export). Nobody but the service role writes:
-- there are no insert/update/delete policies, and the service role bypasses RLS.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('replays', 'replays', false, 1048576, array['application/gzip'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy replays_read_own on storage.objects for select to authenticated
  using (bucket_id = 'replays' and (storage.foldername(name))[1] = (select auth.uid())::text);
