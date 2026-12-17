-- Subscription V2: tiered discounts on the bigger plans, and every existing shop moves to V2 at the same price.
-- Owner decision 2026-12-17 (supersedes «new shops only» of 2026-12-16):
--   * Discounts, monthly and yearly (year = 10 discounted months): Startup 0%, Basic (start) 10%, Plus 15%,
--     Pro 20%, Business (chain) 25%. System Only has none.
--   * Every existing shop moves to the V2 plan with the same price it has today: start 500 -> Basic, pro 1000 -> Plus,
--     chain 5000 -> Business, system 150 -> System Only. It then takes the new plan's limits and discount.
-- Nothing else of the shop changes: trial and launch-offer dates, period end, cycle, coupons, the shop's own
-- discount, bookings and paid invoices stay as they are. A period already paid keeps the terms it was paid for
-- (subscription_v2.paid_plan_at) until the next payment.

-- 1) A quote also carries the price before the plan's discount, for the screens to show it crossed out.
-- subscription_v2.quote_version: copied from 20261212142303_subscription_v2_versioned_offers.sql, adds list_egp / list_pct.
create or replace function subscription_v2.quote_version(p_plan text,p_revision int,p_cycle text,p_at timestamptz)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare v subscription_v2.plan_versions; pl public.plans; full_ int; intro numeric; fixed_rate constant numeric:=50; list_ numeric;
begin
  select * into v from subscription_v2.plan_versions where plan_key=p_plan and revision=p_revision;
  if not found then raise exception 'إصدار الباقة مش موجود.' using errcode='P0001',hint='plan_not_found'; end if;
  if p_cycle is null or p_cycle not in ('month','year') or p_at is null then
    raise exception 'المدة مش مظبوطة.' using errcode='P0001';
  end if;
  pl:=jsonb_populate_record(null::public.plans,v.snapshot);
  full_:=case when p_cycle='year' then pl.usd*v.annual_months else pl.usd end;
  intro:=round(pl.usd*(100-pl.discount_pct)/100.0,2);
  list_:=(v.snapshot->>'list_usd')::numeric*case when p_cycle='year' then v.annual_months else 1 end;
  if list_<=full_ then list_:=null; end if;
  return jsonb_build_object('plan',pl.key,'name',pl.name,'cycle',p_cycle,'usd',full_,
    'usd_full',full_,'discount_pct',0,'intro_pct',case when p_cycle='month' then pl.discount_pct else 0 end,
    'intro_usd',case when p_cycle='month' then intro end,'egp_per_usd',fixed_rate,'rate_date',p_at,
    'egp',(full_*fixed_rate)::int,'egp_full',(full_*fixed_rate)::int,
    'intro_egp',case when p_cycle='month' then (ceil(intro*fixed_rate/5)*5)::int end,
    'list_egp',(list_*fixed_rate)::int,'list_pct',round(100-full_*100/list_)::int,
    'period_end',public.add_period(p_at,p_cycle));
end $$;
revoke all on function subscription_v2.quote_version(text,int,text,timestamptz) from public,anon,authenticated,service_role;

-- 2) The discounted price is the plan's price: a new immutable version, like an admin price edit
-- (admin_v2_set_offer_price), keeping the price before the discount as list_usd. Invoices and periods already
-- made keep their own version. Prices stay whole multiples of 50 EGP (1 usd).
with d(plan_key, pct) as (values ('start', 10), ('plus', 15), ('pro', 20), ('chain', 25)),
cur as (
  select v.*, d.pct, coalesce((v.snapshot->>'list_usd')::numeric, (v.snapshot->>'usd')::numeric) as list_usd
  from d
  join subscription_v2.offer_versions o on o.plan_key = d.plan_key
  join subscription_v2.plan_versions v on v.plan_key = o.plan_key and v.revision = o.revision
), made as (
  insert into subscription_v2.plan_versions (plan_key, revision, source_key, state, snapshot, included_shops, annual_months, quota_basis)
  select c.plan_key, (select max(x.revision) + 1 from subscription_v2.plan_versions x where x.plan_key = c.plan_key),
    c.source_key, c.state,
    c.snapshot || jsonb_build_object('usd', floor(c.list_usd * (100 - c.pct) / 100), 'list_usd', c.list_usd),
    c.included_shops, c.annual_months, c.quota_basis
  from cur c
  returning plan_key, revision
)
update subscription_v2.offer_versions o set revision = m.revision, selected_at = statement_timestamp()
from made m where m.plan_key = o.plan_key;

-- 3) Every existing main shop joins V2. Old key -> V2 key with the same monthly price; only pro changes key
-- (V2 pro is the 2000 EGP plan). Branches follow their main shop (is_v2_shop). Deleted shops stay as they are.
do $$
declare moved int; renamed int; r record;
begin
  -- A pending order or a running paid period on the old pro would be settled or kept as the new, dearer pro.
  -- None exists in either database today; stop instead of guessing if one appears before this runs.
  if exists (
    select 1 from public.invoices i
    join public.shops sh on sh.id = i.shop_id and sh.main_shop_id is null and sh.deleted_at is null
    where not exists (select 1 from subscription_v2.shop_enrollments e where e.shop_id = sh.id)
      and 'pro' in (i.plan, i.change_from_plan)
      and (i.status = 'pending' or (i.status = 'paid' and i.period_end > now()))
  ) or exists (select 1 from public.subscriptions s where s.next_plan_invoice is not null
                 and not subscription_v2.is_v2_shop(s.shop_id)) then
    raise exception 'Move to V2 blocked: an old shop has a pending order, a paid pro period or a scheduled plan change'
      using errcode = '55000';
  end if;

  create temp table v2_moving on commit drop as
  select sh.id as shop_id, sh.owner_id, s.plan as from_plan,
    case s.plan when 'pro' then 'plus' else s.plan end as to_plan
  from public.shops sh
  left join public.subscriptions s on s.shop_id = sh.id
  where sh.main_shop_id is null and sh.deleted_at is null
    and not exists (select 1 from subscription_v2.shop_enrollments e where e.shop_id = sh.id);

  if exists (select 1 from v2_moving m where m.from_plan is not null
               and not exists (select 1 from subscription_v2.offer_versions o where o.plan_key = m.to_plan)) then
    raise exception 'Move to V2 blocked: an old shop is on a plan with no V2 offer' using errcode = '55000';
  end if;

  insert into subscription_v2.shop_enrollments (shop_id) select shop_id from v2_moving;
  get diagnostics moved = row_count;

  -- The move is recorded once per shop (the cancelled bulk cutover's audit table, never used before).
  insert into subscription_v2.shop_transitions (shop_id, from_plan, to_plan, to_revision, moved_at)
  select m.shop_id, m.from_plan, m.to_plan, o.revision, now()
  from v2_moving m join subscription_v2.offer_versions o on o.plan_key = m.to_plan;

  update public.subscriptions s set plan = 'plus'
  from v2_moving m where m.shop_id = s.shop_id and s.plan = 'pro';
  get diagnostics renamed = row_count;

  -- Old-catalog snapshots taken on 2026-12-12 for the cancelled cutover would keep the old limits for some
  -- shops only (and not for pro, whose key changed). End them now so every moved shop follows its new plan.
  update subscription_v2.entitlement_pins p set valid_until = now()
  from v2_moving m where m.shop_id = p.shop_id and p.valid_from < now() and p.valid_until > now();

  -- Tell each owner once: same price, new name and limits.
  for r in
    select m.owner_id, m.shop_id, x.name, x.monthly_tickets, x.max_staff, (x.usd * 50)::int as egp
    from v2_moving m
    cross join lateral (select (subscription_v2.offer_plan(m.to_plan)).*) x
    where m.from_plan is not null and m.owner_id is not null
  loop
    perform public.notify_user(r.owner_id, r.shop_id, 'warn', 'باقتك اتحدّثت للباقات الجديدة',
      concat_ws(' ', format('باقتك دلوقتي «%s» بنفس سعرها أو أقل: %s جنيه في الشهر.', r.name, r.egp),
        format('الحدود: %s، وعدد العمال %s.',
          coalesce(r.monthly_tickets::text || ' عميل في الشهر', 'عملاء من غير حد'),
          coalesce(r.max_staff::text, 'من غير حد')),
        'الفترة المجانية والعروض بتاعتك زي ما هي.'));
  end loop;

  raise notice 'V2 move: % shops enrolled, % pro -> plus', moved, renamed;
end $$;
