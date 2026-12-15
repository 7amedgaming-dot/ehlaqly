-- Subscription V2 lifecycle: use the exact future paid invoice for its staff cap.
-- A later catalog edit must not change an already-paid scheduled downgrade.
-- Legacy scheduled invoices and the disabled release gate retain existing behavior.
create function subscription_v2.scheduled_staff_limit(p_shop uuid, p_invoice uuid, p_plan text)
returns int language plpgsql stable security invoker set search_path=pg_catalog as $$
declare n int;
begin
  if exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
    select coalesce(o.max_staff, (v.observed_plan->>'max_staff')::int) into n
    from subscription_v2.paid_periods x
    join subscription_v2.invoice_versions v on v.invoice_id=x.invoice_id
      and v.plan_key=x.plan_key and v.catalog_revision=x.revision
    join public.invoices i on i.id=x.invoice_id and i.shop_id=x.shop_id
      and i.plan=x.plan_key and i.status='paid' and i.kind='plan'
    left join public.shop_plan_overrides o on o.shop_id=x.shop_id
    where x.invoice_id=p_invoice and x.shop_id=p_shop and x.plan_key=p_plan;
    if found then return n; end if;
  end if;
  return (public.plan_for_shop(p_shop,p_plan)).max_staff;
end $$;
revoke all on function subscription_v2.scheduled_staff_limit(uuid,uuid,text) from public,anon,authenticated,service_role;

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
    if b.branch_status <> 'active' or not exists (select 1 from plans where key = s.plan and 'branches' = any (features)) then
      s.status := 'paused';   -- paused or archived, or the main shop left Business: sub_state gives 'ended'
    elsif s.status = 'active' then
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

create or replace function check_scheduled_staff() returns trigger
language plpgsql security definer set search_path = public as $$
declare target_limit int;
begin
  select subscription_v2.scheduled_staff_limit(s.shop_id, i.id, i.plan) into target_limit from subscriptions s
    join invoices i on i.id = s.next_plan_invoice
    where s.shop_id = new.shop_id and s.status = 'active';
  if target_limit is not null and plan_worker_count(new.shop_id) > target_limit then
    raise exception 'عدد العمال أكتر من حد الباقة اللي دفعت لها مقدّمًا.' using errcode = 'P0001', hint = 'plan_limit';
  end if;
  return new;
end $$;
