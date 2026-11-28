-- Migration 8: Polar (polar.sh) replaces Lemon Squeezy as the payment provider (merchant of record, native licence keys).
--
-- * `lemonsqueezy` stays a valid store / provider value, so rows written before the switch (and their history) are kept.
-- * New: entitlements.provider_customer_id. Polar's licence-key API (customer portal) reports the Polar customer id and not an
--   order id, so a licence activation is matched to its purchase through the customer. An activation that arrives before the
--   `order.paid` webhook creates a placeholder row 'customer:<id>' that the webhook later renames to the real order id.
-- * The webhook / licence functions of migration 5 are replaced by Polar versions (drop + create: their arguments changed).
--   Docs: https://polar.sh/docs/features/benefits/license-keys , https://polar.sh/docs/integrate/webhooks/delivery

alter table entitlements drop constraint if exists entitlements_store_check;
alter table entitlements add constraint entitlements_store_check check (store in ('lemonsqueezy','polar','steam'));
alter table webhook_events drop constraint if exists webhook_events_provider_check;
alter table webhook_events add constraint webhook_events_provider_check check (provider in ('lemonsqueezy','polar'));

alter table entitlements add column provider_customer_id text;
create index entitlements_customer_idx on entitlements (store, provider_customer_id);
comment on column entitlements.license_key_hash is 'sha256 of the licence key; the key itself lives with the payment provider';

drop function if exists entitlement_from_order(text, uuid, int, text, text);
drop function if exists entitlement_set_status(text, text);
drop function if exists entitlement_set_key(text, text, text);
drop function if exists entitlement_register_key(text, text, uuid);
drop function if exists entitlement_status(text);

-- First sight of a webhook event (the Standard Webhooks `webhook-id`): 'new', 'retry' (seen, not finished) or 'done'.
create or replace function webhook_begin(p_event_id text, p_type text, p_payload jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare done timestamptz; ins uuid;
begin
  insert into webhook_events (provider, event_id, event_type, payload)
  values ('polar', p_event_id, p_type, p_payload)
  on conflict (provider, event_id) do nothing
  returning id into ins;
  if ins is not null then return 'new'; end if;
  select processed_at into done from webhook_events where provider = 'polar' and event_id = p_event_id;
  return case when done is null then 'retry' else 'done' end;
end $$;

create or replace function webhook_done(p_event_id text) returns void
language sql security definer set search_path = public as $$
  update webhook_events set processed_at = now() where provider = 'polar' and event_id = p_event_id;
$$;

-- order.paid: the entitlement exists and is active. Never changes the status of an existing row (an out-of-order refund must
-- not be undone). A user id that is not a real profile is ignored. Adopts the placeholder row of an earlier activation.
create or replace function entitlement_from_order(p_order_id text, p_user uuid, p_amount_cents int, p_currency text, p_customer_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_customer_id is not null then
    update entitlements set external_order_id = p_order_id
      where store = 'polar' and external_order_id = 'customer:' || p_customer_id
        and not exists (select 1 from entitlements x where x.store = 'polar' and x.external_order_id = p_order_id);
  end if;
  insert into entitlements (user_id, store, external_order_id, provider_customer_id, amount_cents, currency)
  values ((select id from profiles where id = p_user), 'polar', p_order_id, p_customer_id, greatest(0, p_amount_cents), upper(p_currency))
  on conflict (store, external_order_id) do update
    set amount_cents = excluded.amount_cents,
        currency = excluded.currency,
        provider_customer_id = coalesce(entitlements.provider_customer_id, excluded.provider_customer_id),
        user_id = coalesce(entitlements.user_id, excluded.user_id);
end $$;

-- order.refunded (full refund): marks the order refunded. Returns {matched, customer_id, other_active}: `matched` false = the
-- order is not known yet (the caller asks for a retry); `other_active` = the same customer still owns another paid order.
-- Safe to run twice (a retried webhook).
create or replace function entitlement_refund(p_order_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cust text; n int; others boolean;
begin
  update entitlements set status = 'refunded'
    where store = 'polar' and external_order_id = p_order_id
    returning provider_customer_id into cust;
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('matched', false, 'customer_id', null, 'other_active', false); end if;
  select exists (select 1 from entitlements e where e.store = 'polar' and e.provider_customer_id = cust
                   and e.external_order_id <> p_order_id and e.status = 'active') into others;
  return jsonb_build_object('matched', true, 'customer_id', cust, 'other_active', coalesce(others, false));
end $$;

create or replace function entitlement_customer_status(p_customer_id text) returns text
language sql stable security definer set search_path = public as $$
  select status from entitlements
  where store = 'polar' and provider_customer_id = p_customer_id
  order by (status = 'active') desc, updated_at desc limit 1;
$$;

-- A successful licence activation: remember the key's hash and link a signed-in user, on every order of that Polar customer.
-- Without any order yet (the webhook has not arrived) a placeholder is created, with 0 XXX until order.paid fills it in.
-- Returns the customer's current status ('active' wins over refunded / revoked).
create or replace function entitlement_register_key(p_customer_id text, p_key_hash text, p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from entitlements where store = 'polar' and provider_customer_id = p_customer_id) then
    insert into entitlements (user_id, store, external_order_id, provider_customer_id, license_key_hash, amount_cents, currency)
    values ((select id from profiles where id = p_user), 'polar', 'customer:' || p_customer_id, p_customer_id, p_key_hash, 0, 'XXX')
    on conflict (store, external_order_id) do nothing;
  end if;
  update entitlements
    set license_key_hash = coalesce(license_key_hash, p_key_hash),
        user_id = coalesce(user_id, (select id from profiles where id = p_user))
    where store = 'polar' and provider_customer_id = p_customer_id;
  return entitlement_customer_status(p_customer_id);
end $$;

-- The webhook's fallback when the order carried no user id (unchanged rule, now for Polar orders).
create or replace function entitlement_link_buyer_email(p_order_id text, p_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  linked uuid;
begin
  if p_email is null or btrim(p_email) = '' then return null; end if;
  select array_agg(id) into ids from (
    select u.id from auth.users u
    where lower(u.email) = lower(btrim(p_email)) and u.email_confirmed_at is not null
    limit 2
  ) m;
  if ids is null or cardinality(ids) <> 1 then return null; end if;
  update entitlements e set user_id = ids[1]
    where e.store = 'polar' and e.external_order_id = p_order_id and e.user_id is null
      and exists (select 1 from profiles p where p.id = ids[1])
    returning e.user_id into linked;
  return linked;
end $$;

revoke all on function entitlement_from_order(text, uuid, int, text, text) from public, anon, authenticated;
revoke all on function entitlement_refund(text) from public, anon, authenticated;
revoke all on function entitlement_register_key(text, text, uuid) from public, anon, authenticated;
revoke all on function entitlement_customer_status(text) from public, anon, authenticated;
revoke all on function entitlement_link_buyer_email(text, text) from public, anon, authenticated;
revoke all on function webhook_begin(text, text, jsonb) from public, anon, authenticated;
revoke all on function webhook_done(text) from public, anon, authenticated;
grant execute on function entitlement_from_order(text, uuid, int, text, text) to service_role;
grant execute on function entitlement_refund(text) to service_role;
grant execute on function entitlement_register_key(text, text, uuid) to service_role;
grant execute on function entitlement_customer_status(text) to service_role;
grant execute on function entitlement_link_buyer_email(text, text) to service_role;
grant execute on function webhook_begin(text, text, jsonb) to service_role;
grant execute on function webhook_done(text) to service_role;
