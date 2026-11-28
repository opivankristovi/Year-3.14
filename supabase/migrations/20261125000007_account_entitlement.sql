-- Account-linked entitlement ("buy once, unlocked everywhere you sign in").
--
-- 1. my_entitlement(): what the signed-in user owns. SECURITY INVOKER, so the `entitlements_read_own` policy decides what it
--    can see: a user only ever gets their own rows. Refunded and revoked orders never count.
-- 2. entitlement_link_buyer_email(): the webhook's fallback when the checkout carried no user id. It links an order to an
--    account only when exactly one auth user has that email AND the address is confirmed (Discord and magic-link sign-ins
--    confirm it). An unconfirmed address, an unknown one, or an ambiguous one links nothing.

create or replace function my_entitlement() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'unlocked', exists (select 1 from entitlements e where e.user_id = (select auth.uid()) and e.status = 'active'),
    'status', coalesce(
      (select e.status from entitlements e where e.user_id = (select auth.uid()) order by (e.status = 'active') desc, e.updated_at desc limit 1),
      'none'),
    'store', (select e.store from entitlements e where e.user_id = (select auth.uid()) order by (e.status = 'active') desc, e.updated_at desc limit 1)
  );
$$;

-- Returns the user the order was linked to, or null when nothing was linked (already linked, no match, unverified, ambiguous).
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
    where e.store = 'lemonsqueezy' and e.external_order_id = p_order_id and e.user_id is null
      and exists (select 1 from profiles p where p.id = ids[1])
    returning e.user_id into linked;
  return linked;
end $$;

revoke all on function my_entitlement() from public, anon;
grant execute on function my_entitlement() to authenticated;
revoke all on function entitlement_link_buyer_email(text, text) from public, anon, authenticated;
grant execute on function entitlement_link_buyer_email(text, text) to service_role;
