-- Migration 9: Year-3.14 is free (owner decision, 2026-11-27). Everything that existed only to sell the app is removed.
--
-- * entitlements: one row per purchase (RLS, owner-read policy, indexes, updated_at trigger). No more purchases, so no table.
--   Order records are no longer kept; the privacy policy no longer lists payments.
-- * webhook_events: idempotency log for payment-provider webhooks. Nothing else wrote to it, so it goes too.
-- * my_entitlement() and the service-role helpers of migrations 5, 7 and 8 (webhook_begin, webhook_done, entitlement_*).
--
-- Everything is dropped with IF EXISTS so the migration is safe to run on a database that never had (or already lost) any of
-- these objects. Nothing else references them: profiles, runs, charts, achievements, reports, daily challenges and rate limits
-- are untouched. Dropping a table also drops its policies, indexes and triggers.

drop function if exists my_entitlement();
drop function if exists entitlement_link_buyer_email(text, text);
drop function if exists entitlement_from_order(text, uuid, int, text, text);
drop function if exists entitlement_refund(text);
drop function if exists entitlement_register_key(text, text, uuid);
drop function if exists entitlement_customer_status(text);
drop function if exists webhook_begin(text, text, jsonb);
drop function if exists webhook_done(text);

drop table if exists entitlements;
drop table if exists webhook_events;
