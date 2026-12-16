-- Subscription V2: the atomic same-price move of existing shops (Q-02), plus the notices before limits change.
-- NOTHING MOVES HERE. This migration only installs private functions. The release gate stays OFF and its
-- check constraint (release_gate_v2_enabled_check) still makes run_cutover(true) fail and roll back as a whole;
-- only a later, separately approved release may drop that constraint.
--
-- Owner decision 2026-12-16: a moved shop keeps its old limits until its current period ends, gets a notice,
-- then follows the new limits. No change to price, cycle, end date, discounts or existing bookings.

-- One row per main shop that was moved: the audit of the move and the date its old rights end.
create table subscription_v2.shop_transitions (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  from_plan text not null,
  to_plan text not null,
  to_revision integer,                 -- null: an ended shop on a retired plan, left as it was
  legacy_terms jsonb,                  -- null: the shop had no running subscription at the move
  rights_until timestamptz,
  moved_at timestamptz not null,
  check ((legacy_terms is null) = (rights_until is null))
);
create table subscription_v2.transition_notices (
  shop_id uuid not null references public.shops(id) on delete cascade,
  stage text not null check (stage in ('moved', 'soon')),
  ends_at timestamptz not null,
  sent_at timestamptz not null,
  primary key (shop_id, stage, ends_at)
);
alter table subscription_v2.shop_transitions enable row level security;
alter table subscription_v2.transition_notices enable row level security;
revoke all on subscription_v2.shop_transitions, subscription_v2.transition_notices
  from public, anon, authenticated, service_role;

-- Live plan -> the one latest draft with the same source plan and the same monthly AND yearly price.
-- Read it before the new prices are published.
create function subscription_v2.same_price_plan_map(p_at timestamptz)
returns table(legacy_key text, target_key text, target_revision integer, month_egp numeric, year_egp numeric,
  discount_matches boolean)
language sql stable security invoker set search_path = pg_catalog as $$
  with target as (
    select l.*, (subscription_v2.quote_version(l.plan_key, l.revision, 'month', p_at)->>'egp_full')::numeric as m,
      (subscription_v2.quote_version(l.plan_key, l.revision, 'year', p_at)->>'egp_full')::numeric as y
    from (select distinct on (v.plan_key) v.plan_key, v.revision, v.source_key, v.snapshot
          from subscription_v2.plan_versions v where v.state = 'draft' order by v.plan_key, v.revision desc) l
  ), live as (
    select p.key, p.discount_pct, (public.plan_quote(p.key, 'month')->>'egp_full')::numeric as m,
      (public.plan_quote(p.key, 'year')->>'egp_full')::numeric as y
    from public.plans p where p.active
  )
  select l.key, t.plan_key, t.revision, l.m, l.y, (t.snapshot->>'discount_pct')::int = l.discount_pct
  from live l join target t on t.m = l.m and t.y = l.y and t.source_key = l.key
  where (select count(*) from target x where x.m = l.m and x.y = l.y) = 1
$$;

-- What gets smaller between two sets of terms, in plain Arabic; null when nothing does.
create function subscription_v2.limits_reduced_text(o public.plans, n public.plans) returns text
language sql stable security invoker set search_path = pg_catalog as $$
  select nullif(concat_ws('، ',
    case when n.monthly_tickets is not null and (o.monthly_tickets is null or o.monthly_tickets > n.monthly_tickets) then
      format('الحجوزات في الشهر%s %s بدل %s', case when 'branches' = any (n.features) then ' لكل فرع' else '' end,
        n.monthly_tickets, coalesce(o.monthly_tickets::text, 'عدد مفتوح')) end,
    case when n.max_staff is not null and (o.max_staff is null or o.max_staff > n.max_staff) then
      format('العمال %s بدل %s', n.max_staff, coalesce(o.max_staff::text, 'عدد مفتوح')) end,
    case when n.max_chairs is not null and (o.max_chairs is null or o.max_chairs > n.max_chairs) then
      format('الكراسي %s بدل %s', n.max_chairs, coalesce(o.max_chairs::text, 'عدد مفتوح')) end,
    case when not (n.features @> o.features) then 'وبعض مزايا الباقة هتتغيّر' end), '')
$$;

-- Two notices to the owner: one at the move, one in the last 7 days before the old limits end. Each is sent once
-- per end date. An order made before the move keeps its old terms when it is paid later, so its period counts too.
create function subscription_v2.transition_notices_tick(p_at timestamptz) returns integer
language plpgsql security invoker set search_path = pg_catalog as $$
declare r record; old_ public.plans; new_ public.plans; o public.shop_plan_overrides; less text; day_ text;
  renamed boolean; soon boolean; n integer := 0;
begin
  if not exists (select 1 from subscription_v2.release_gate where singleton and v2_enabled) then return 0; end if;
  for r in
    select t.shop_id, t.from_plan, t.to_plan, sh.owner_id, s.plan, e.ends_at
    from subscription_v2.shop_transitions t
    join public.shops sh on sh.id = t.shop_id and sh.deleted_at is null
    cross join lateral public.effective_subscription(t.shop_id, p_at) s
    cross join lateral (select greatest(
      case when s.plan = t.to_plan then t.rights_until end,
      (select max(x.valid_until) from subscription_v2.paid_periods x
        join public.invoices i on i.id = x.invoice_id and i.status = 'paid'
        join subscription_v2.plan_versions v on v.plan_key = x.plan_key and v.revision = x.revision
        where x.shop_id = t.shop_id and x.plan_key = s.plan and v.state = 'legacy_snapshot')) as ends_at) e
    where e.ends_at > p_at and public.sub_state(t.shop_id, p_at) in ('active', 'trial', 'grace')
    order by t.shop_id
  loop
    soon := r.ends_at <= p_at + interval '7 days';
    if exists (select 1 from subscription_v2.transition_notices x where x.shop_id = r.shop_id and x.stage = 'moved')
       and (not soon or exists (select 1 from subscription_v2.transition_notices x
         where x.shop_id = r.shop_id and x.stage = 'soon' and x.ends_at = r.ends_at))
    then continue; end if;

    old_ := subscription_v2.plan_for_shop_at(r.shop_id, r.plan, p_at);
    select (jsonb_populate_record(null::public.plans, v.snapshot)).* into new_
    from subscription_v2.offer_versions f
    join subscription_v2.plan_versions v on v.plan_key = f.plan_key and v.revision = f.revision
    where f.plan_key = r.plan;
    if not found then continue; end if;
    -- Limits the team set for this shop itself stay after the move too.
    select * into o from public.shop_plan_overrides where shop_id = r.shop_id;
    if found then
      new_.max_staff := coalesce(o.max_staff, new_.max_staff);
      new_.max_chairs := coalesce(o.max_chairs, new_.max_chairs);
      new_.monthly_tickets := coalesce(o.monthly_tickets, new_.monthly_tickets);
    end if;
    less := subscription_v2.limits_reduced_text(old_, new_);
    renamed := r.plan = r.to_plan and r.from_plan <> r.to_plan;
    day_ := to_char(r.ends_at at time zone 'Africa/Cairo', 'DD/MM/YYYY');

    if not exists (select 1 from subscription_v2.transition_notices x where x.shop_id = r.shop_id and x.stage = 'moved') then
      if less is null and not renamed then continue; end if;
      insert into subscription_v2.transition_notices(shop_id, stage, ends_at, sent_at)
        select r.shop_id, st, r.ends_at, p_at from unnest(array['moved', 'soon']) st where st = 'moved' or soon;
      perform public.notify_user(r.owner_id, r.shop_id, 'warn', 'باقتك اتحدّثت بنفس السعر', concat_ws(' ',
        case when renamed then format('باقتك بقى اسمها «%s» وبنفس السعر.', new_.name) end,
        case when less is not null then format('حدودك الحالية مستمرة لحد %s. بعد كده: %s.', day_, less) end));
      n := n + 1;
    elsif less is not null then
      insert into subscription_v2.transition_notices(shop_id, stage, ends_at, sent_at) values (r.shop_id, 'soon', r.ends_at, p_at);
      perform public.notify_user(r.owner_id, r.shop_id, 'warn', 'حدود باقتك هتتغيّر قريب',
        format('من يوم %s: %s. لو محتاج أكتر، تقدر ترقّي من «الاشتراك».', day_, less));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- live version: 20261212000233_prorated_plan_changes.sql; adds the transition notices (none while the gate is OFF).
create or replace function billing_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; q jsonb;
begin
  for r in select s.shop_id from subscriptions s join invoices i on i.id = s.next_plan_invoice
    where s.status = 'active' and i.period_start <= now() order by s.shop_id
  loop
    perform apply_scheduled_plan(r.shop_id);
  end loop;
  for r in
    select s.* from subscriptions s
    where s.status = 'active' and s.auto_renew and s.renew_approved_at is not null and s.period_end <= now() + interval '1 day'
      and not exists (select 1 from invoices i where i.shop_id = s.shop_id and i.status = 'pending')
  loop
    q := plan_quote(r.plan, r.cycle);
    if q->>'egp' is null then continue; end if;
    insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, auto_renew, is_renewal, idempotency_key)
    values (r.shop_id, r.plan, r.cycle, (q->>'usd')::int, (q->>'egp_per_usd')::numeric, (q->>'rate_date')::timestamptz, (q->>'egp')::int,
            true, true, 'renew-' || r.shop_id || '-' || to_char(r.period_end, 'YYYYMMDD'));
    n := n + 1;
  end loop;
  perform plan_end_reminders_tick();
  perform subscription_v2.transition_notices_tick(now());
  return n;
end $$;

-- run_cutover(false): refresh the private pins and report counts and blockers; no public row changes.
-- run_cutover(true): lock the billing tables, check again, then do the whole move or none of it.
-- search_path is public because a trigger on subscriptions calls public functions by short name.
create function subscription_v2.run_cutover(p_apply boolean) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  at_ constant timestamptz := now();   -- pins start at the transaction time, so every now() read below sees them
  map_ jsonb; blockers text[] := '{}'; report jsonb; c bigint; eligible bigint; pinned bigint; matched bigint; moved bigint; m record;
begin
  if p_apply is null then raise exception 'Say whether to apply the cutover' using errcode = '22004'; end if;
  if p_apply then
    perform set_config('lock_timeout', '5s', true);
    lock table public.plans, public.shops, public.subscriptions, public.shop_plan_overrides, public.invoices,
      public.shop_drafts, public.faq in share row exclusive mode;
  end if;
  perform 1 from subscription_v2.release_gate where singleton and not v2_enabled for update;
  if not found or exists (select 1 from subscription_v2.offer_versions) or exists (select 1 from subscription_v2.shop_transitions)
  then raise exception 'Subscription V2 was already released' using errcode = '55000'; end if;

  report := subscription_v2.prepare_legacy_pins();
  update subscription_v2.entitlement_pins set valid_from = at_;
  select coalesce(jsonb_object_agg(x.legacy_key, to_jsonb(x)), '{}') into map_ from subscription_v2.same_price_plan_map(at_) x;

  -- Anything unclear stops the move; a person settles it first.
  select count(*) into c from public.plans p where p.active and not map_ ? p.key;
  if c > 0 then blockers := blockers || format('active_plans_without_same_price_target=%s', c); end if;
  select count(*) into c from jsonb_each(map_) x where not (x.value->>'discount_matches')::boolean;
  if c > 0 then blockers := blockers || format('launch_discount_differs_from_draft=%s', c); end if;

  select count(*) into eligible from public.shops sh
    cross join lateral public.effective_subscription(sh.id, at_) s
    where sh.deleted_at is null and s.plan is not null and public.sub_state(sh.id, at_) in ('active', 'trial', 'grace');
  select count(*) into pinned from subscription_v2.entitlement_pins;
  select count(*) into matched from subscription_v2.same_price_destinations(at_);
  if eligible <> pinned or eligible <> matched then
    blockers := blockers || format('shops_without_exact_match=%s', greatest(abs(eligible - matched), abs(eligible - pinned)));
  end if;

  select count(*) into c from public.invoices i left join subscription_v2.invoice_versions v on v.invoice_id = i.id
    where i.status = 'pending' and i.kind = 'plan' and (v.invoice_id is null or v.catalog_revision is null
      or v.quote_core is distinct from subscription_v2.invoice_quote_core(i));
  if c > 0 then blockers := blockers || format('pending_orders_without_version=%s', c); end if;
  -- A key that changes meaning (today's pro is Plus; the new pro costs more) cannot be paid after the move.
  select count(*) into c from public.invoices i where i.status = 'pending' and i.kind = 'plan' and exists (
    select 1 from jsonb_each(map_) x where x.key in (i.plan, i.change_from_plan) and x.value->>'target_key' <> x.key);
  if c > 0 then blockers := blockers || format('pending_orders_on_renamed_plan=%s', c); end if;
  select count(*) into c from public.subscriptions s where s.next_plan_invoice is not null;
  if c > 0 then blockers := blockers || format('scheduled_plan_changes=%s', c); end if;

  report := report || jsonb_build_object('applied', false, 'eligible_shops', eligible, 'matched_shops', matched,
    'plan_map', (select coalesce(jsonb_object_agg(x.key, x.value->>'target_key'), '{}') from jsonb_each(map_) x),
    'blockers', to_jsonb(blockers));
  if not p_apply then return report; end if;
  if cardinality(blockers) > 0 then
    raise exception 'Subscription V2 cutover blocked: %', array_to_string(blockers, ', ') using errcode = '55000';
  end if;

  insert into subscription_v2.shop_transitions(shop_id, from_plan, to_plan, to_revision, legacy_terms, rights_until, moved_at)
  select sh.id, s.plan, coalesce(map_->s.plan->>'target_key', s.plan), (map_->s.plan->>'target_revision')::int, p.effective_plan,
    case when p.shop_id is null then null
         when b.ends_at > at_ then greatest(b.ends_at, s.temp_until)
         else p.valid_until end, at_
  from public.subscriptions s
  join public.shops sh on sh.id = s.shop_id and sh.deleted_at is null and sh.main_shop_id is null
  left join subscription_v2.entitlement_pins p on p.shop_id = sh.id
  cross join lateral (select case s.status when 'trial' then s.trial_ends_at when 'active' then s.period_end end as ends_at) b;

  -- Publish the latest approved drafts. Being open for sale and hidden at signup follow the plan they came from.
  insert into public.plans as t (key, name, name_en, icon, usd, monthly_tickets, sort, tier, mode, active, discount_pct,
    max_staff, max_chairs, public_listing, referral_rewards, public_offer, features, color, branch_usd, description, signup_hidden)
  select d.key, d.name, d.name_en, d.icon, d.usd, d.monthly_tickets, d.sort, d.tier, d.mode, true, d.discount_pct,
    d.max_staff, d.max_chairs, d.public_listing, d.referral_rewards, d.public_offer, d.features, d.color, d.branch_usd, d.description,
    src.signup_hidden
  from (select distinct on (v.plan_key) v.* from subscription_v2.plan_versions v where v.state = 'draft'
        order by v.plan_key, v.revision desc) l
  join public.plans src on src.key = l.source_key
  cross join lateral jsonb_populate_record(null::public.plans, l.snapshot) d
  on conflict (key) do update set name = excluded.name, name_en = excluded.name_en, icon = excluded.icon, usd = excluded.usd,
    monthly_tickets = excluded.monthly_tickets, sort = excluded.sort, tier = excluded.tier, mode = excluded.mode, active = true,
    discount_pct = excluded.discount_pct, max_staff = excluded.max_staff, max_chairs = excluded.max_chairs,
    public_listing = excluded.public_listing, referral_rewards = excluded.referral_rewards, public_offer = excluded.public_offer,
    features = excluded.features, color = excluded.color, branch_usd = excluded.branch_usd, description = excluded.description,
    signup_hidden = excluded.signup_hidden;
  insert into subscription_v2.offer_versions(plan_key, revision, selected_at)
  select v.plan_key, max(v.revision), at_ from subscription_v2.plan_versions v where v.state = 'draft' group by v.plan_key;

  -- The old rights follow the shop under its new plan key.
  update subscription_v2.entitlement_pins p set plan_key = x.value->>'target_key', revision = (x.value->>'target_revision')::int,
    effective_plan = p.effective_plan || jsonb_build_object('key', n.key, 'name', n.name, 'name_en', n.name_en)
  from jsonb_each(map_) x join public.plans n on n.key = x.value->>'target_key'
  where x.key = p.plan_key and x.value->>'target_key' <> x.key;

  -- The check constraint stops here until the release that is allowed to remove it. The gate opens before the plan
  -- keys move, so triggers on subscriptions read the shop's kept rights, not the new plan.
  update subscription_v2.release_gate set v2_enabled = true where singleton;
  update public.subscriptions s set plan = map_->s.plan->>'target_key'
    where map_->s.plan->>'target_key' <> s.plan;
  get diagnostics moved = row_count;
  update public.shop_drafts d set plan = map_->d.plan->>'target_key'
    where map_->d.plan->>'target_key' <> d.plan and d.claimed_at is null and d.cancelled_at is null;
  -- Help written for a plan also covers the new plans made from it.
  for m in select distinct v.plan_key, v.source_key from subscription_v2.plan_versions v
    where v.state = 'draft' and v.plan_key <> v.source_key
  loop
    update public.faq f set plans = f.plans || m.plan_key where m.source_key = any (f.plans) and not m.plan_key = any (f.plans);
  end loop;

  -- Check the result before anything is kept.
  perform subscription_v2.selected_offer_revision(o.plan_key) from subscription_v2.offer_versions o;
  if exists (select 1 from jsonb_each(map_) x
       where (public.plan_quote(x.value->>'target_key', 'month')->>'egp_full')::numeric is distinct from (x.value->>'month_egp')::numeric
          or (public.plan_quote(x.value->>'target_key', 'year')->>'egp_full')::numeric is distinct from (x.value->>'year_egp')::numeric)
  then raise exception 'A moved plan changed price' using errcode = '55000'; end if;
  if exists (select 1 from subscription_v2.entitlement_pins p cross join lateral public.effective_subscription(p.shop_id, at_) s
       where s.plan is distinct from p.plan_key
          or to_jsonb(subscription_v2.plan_for_shop_at(p.shop_id, p.plan_key, at_)) is distinct from p.effective_plan)
  then raise exception 'A moved shop lost its current rights' using errcode = '55000'; end if;

  return report || jsonb_build_object('applied', true, 'v2_enabled', true, 'plan_keys_changed', moved,
    'notices', subscription_v2.transition_notices_tick(at_));
end $$;

revoke all on function subscription_v2.same_price_plan_map(timestamptz),
  subscription_v2.limits_reduced_text(public.plans, public.plans),
  subscription_v2.transition_notices_tick(timestamptz),
  subscription_v2.run_cutover(boolean) from public, anon, authenticated, service_role;
revoke all on function billing_tick() from public, anon, authenticated;
