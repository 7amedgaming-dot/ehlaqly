-- Subscription V2 for new shops only (#501): Business includes 3 shops (main + 2 branches).
-- plan_versions.included_shops was never read, so branch_fee_lines charged every branch.
-- For an enrolled billing root, the oldest active branches covered by its terms (paid
-- version, else the selected offer) are not charged and are not capped at branch_paid_until.
-- A legacy shop gets an empty list, so its branch fees and branch states are unchanged.
-- Slots are deterministic: active, not deleted, by created_at then id. Pausing or archiving
-- an included branch frees its slot for the next active branch.
create function subscription_v2.included_branch_ids(p_main uuid, p_plan text, p_at timestamptz)
returns uuid[] language plpgsql stable security invoker set search_path = pg_catalog as $$
declare n int;
begin
  if p_main is null or p_plan is null or not subscription_v2.is_v2_shop(p_main) then return '{}'; end if;
  select v.included_shops into n
  from subscription_v2.paid_periods x
  join public.invoices i on i.id = x.invoice_id and i.status = 'paid'
  join subscription_v2.plan_versions v on v.plan_key = x.plan_key and v.revision = x.revision
  where x.shop_id = p_main and x.plan_key = p_plan and x.valid_from <= p_at
  order by x.valid_from desc, x.settled_at desc, x.invoice_id desc limit 1;
  if n is null then
    select v.included_shops into n from subscription_v2.offer_versions o
    join subscription_v2.plan_versions v on v.plan_key = o.plan_key and v.revision = o.revision
    where o.plan_key = p_plan;
  end if;
  if coalesce(n, 1) <= 1 then return '{}'; end if;
  return array(select b.id from public.shops b
    where b.main_shop_id = p_main and b.deleted_at is null and b.branch_status = 'active'
    order by b.created_at, b.id limit n - 1);
end $$;
revoke all on function subscription_v2.included_branch_ids(uuid, text, timestamptz) from public, anon, authenticated, service_role;

-- public.effective_subscription: copied from 20261215045941_subscription_v2_plan_change_paid_version.sql
create or replace function effective_subscription(p_shop uuid, p_at timestamptz) returns subscriptions
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; i invoices; target_limit int; b shops;
begin
  select * into b from shops where id = p_shop;
  if b.main_shop_id is not null then
    s := effective_subscription(b.main_shop_id, p_at);
    s.shop_id := p_shop;
    s.next_plan_invoice := null;
    s.temp_until := null; s.temp_invoice := null;
    if b.branch_status <> 'active' or not coalesce('branches' = any ((subscription_v2.plan_for_shop_at(b.main_shop_id, s.plan, p_at)).features), false) then
      s.status := 'paused';   -- paused or archived, or the main shop left Business: sub_state gives 'ended'
    elsif s.status = 'active' and not (b.id = any (subscription_v2.included_branch_ids(b.main_shop_id, s.plan, p_at))) then
      s.period_end := least(s.period_end, coalesce(b.branch_paid_until, '-infinity'::timestamptz));
    end if;
    return s;
  end if;
  select * into s from subscriptions where shop_id = p_shop;
  if s.status = 'active' and s.next_plan_invoice is not null then
    select * into i from invoices where id = s.next_plan_invoice and shop_id = p_shop
      and status = 'paid' and period_start <= p_at;
    if found then
      target_limit := subscription_v2.scheduled_staff_limit(p_shop, i.id, i.plan);
      if target_limit is not null and plan_worker_count(p_shop) > target_limit then return s; end if;
      s.plan := i.plan;
      s.cycle := i.cycle;
      s.period_end := i.period_end;
      s.next_plan_invoice := null;
    end if;
  end if;
  return s;
end $$;

-- public.branch_fee_lines: copied from 20261214211827_subscription_v2_branch_fee_paid_version.sql
create or replace function branch_fee_lines(p_main uuid)
returns table (branch_id uuid, name text, paid_until timestamptz, from_at timestamptz, egp int)
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; full_ int; cycle_len numeric;
begin
  s := effective_subscription(p_main, now());
  if s.status is distinct from 'active' or s.period_end is null or s.period_end <= now() then return; end if;
  select pl.branch_usd * 50 * case when s.cycle = 'year' then 10 else 1 end into full_
    from plan_for_shop(p_main, s.plan) pl where 'branches' = any (pl.features);
  if full_ is null then return; end if;
  cycle_len := extract(epoch from (s.period_end - (s.period_end - case s.cycle when 'year' then interval '1 year' else interval '1 month' end)));
  return query
    select b.id, b.name, b.branch_paid_until, greatest(now(), coalesce(b.branch_paid_until, now())),
           least(full_, ceil(full_ * extract(epoch from (s.period_end - greatest(now(), coalesce(b.branch_paid_until, now())))) / cycle_len))::int
    from shops b
    where b.main_shop_id = p_main and b.deleted_at is null and b.branch_status = 'active'
      and not (b.id = any (subscription_v2.included_branch_ids(p_main, s.plan, now())))
      and coalesce(b.branch_paid_until, '-infinity') < s.period_end
    order by b.created_at;
end $$;
