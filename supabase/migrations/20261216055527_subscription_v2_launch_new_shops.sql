-- Subscription V2 launch for NEW shops only (#501). Owner go-ahead 2026-12-16 («شغلها»,
-- then «Launch on current screens»). Copied from the prepared, PGlite-tested launch file.
-- Existing shops are never enrolled and keep the legacy catalog, prices and limits.
-- Rollback: update subscription_v2.release_gate set enroll_new_shops = false (stops new
-- enrollments; shops already enrolled stay on V2, enrollment is immutable).
--
-- Offers (owner-approved table, SUBSCRIPTION_V2_PLAN.md; EGP = usd x 50, year = 10 months):
--   startup rev 2  300 EGP  30 bookings   2 staff
--   start   rev 2  500 EGP  100 bookings  5 staff   (Basic)
--   plus    rev 2  1000 EGP 300 bookings  10 staff
--   pro     rev 2  2000 EGP 1000 bookings 15 staff
--   chain   rev 2  5000 EGP 1000/shop     50 staff, 3 shops, extra branch 1500
--   system  rev 3  150 EGP  no online     20 staff, 20 chairs

-- V2-only keys need a plans row for the plans(key) foreign keys. Inactive and hidden,
-- so legacy catalog, legacy quotes and trial choices never offer them.
insert into public.plans
select (jsonb_populate_record(null::public.plans,
          v.snapshot || jsonb_build_object('active', false, 'signup_hidden', true))).*
from subscription_v2.plan_versions v
where (v.plan_key, v.revision) in (('startup', 2), ('plus', 2))
on conflict (key) do nothing;

insert into subscription_v2.offer_versions (plan_key, revision) values
  ('startup', 2), ('start', 2), ('plus', 2), ('pro', 2), ('chain', 2), ('system', 3);

-- Shops inserted from here on (main shops; branches follow their root) are enrolled.
alter table subscription_v2.release_gate drop constraint enrollment_not_launched;
update subscription_v2.release_gate set enroll_new_shops = true where singleton;
