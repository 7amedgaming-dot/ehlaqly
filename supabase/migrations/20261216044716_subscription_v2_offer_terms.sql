-- Subscription V2 for new shops only (#501): an enrolled shop takes its terms
-- only from the selected immutable offer (offer_versions -> plan_versions).
-- The public plans row is never compared or changed, so legacy shops keep
-- today's catalog and an admin edit of a plans row cannot reprice V2.
-- Enrollment is still locked off: no live shop changes behaviour.

create function subscription_v2.offer_revision(p_plan text) returns int
language plpgsql stable security invoker set search_path = pg_catalog as $$
declare rev int;
begin
  select o.revision into rev from subscription_v2.offer_versions o where o.plan_key = p_plan;
  if rev is null then
    raise exception 'راجع إعدادات الباقة قبل الطلب.' using errcode = 'P0001', hint = 'invoice_version_review';
  end if;
  return rev;
end $$;

-- Null (key is null) when no offer is selected for the key.
create function subscription_v2.offer_plan(p_plan text) returns public.plans
language sql stable security invoker set search_path = pg_catalog as $$
  select jsonb_populate_record(null::public.plans, v.snapshot)
  from subscription_v2.offer_versions o
  join subscription_v2.plan_versions v on v.plan_key = o.plan_key and v.revision = o.revision
  where o.plan_key = p_plan
$$;
revoke all on function subscription_v2.offer_revision(text), subscription_v2.offer_plan(text)
  from public, anon, authenticated, service_role;

create or replace function subscription_v2.shop_plan_quote(p_shop uuid, p_plan text, p_cycle text) returns jsonb
language plpgsql stable security invoker set search_path = pg_catalog as $$
begin
  if subscription_v2.is_v2_shop(p_shop) then
    return subscription_v2.quote_version(p_plan, subscription_v2.offer_revision(p_plan), p_cycle, now());
  end if;
  return public.plan_quote(p_plan, p_cycle);
end $$;

-- subscription_v2.plan_for_shop_at: copied from 20261216041724_subscription_v2_per_shop_routing.sql
create or replace function subscription_v2.plan_for_shop_at(p_shop uuid,p_plan text,p_at timestamptz)
returns public.plans language plpgsql stable security invoker set search_path=pg_catalog as $$
declare p public.plans; o public.shop_plan_overrides;
begin
  if subscription_v2.is_v2_shop(p_shop) then
    p:=subscription_v2.paid_plan_at(p_shop,p_plan,p_at);
    if p.key is null then p:=subscription_v2.pinned_plan(p_shop,p_plan,p_at); end if;
    -- No paid or pinned terms yet (trial, first checkout): the selected offer, never the legacy row.
    if p.key is null then p:=subscription_v2.offer_plan(p_plan); end if;
  end if;
  if p.key is null then
    select * into p from public.plans where key=p_plan;
    if not found then return null; end if;
  end if;
  select * into o from public.shop_plan_overrides where shop_id=p_shop;
  if found then
    p.max_staff:=coalesce(o.max_staff,p.max_staff);
    p.max_chairs:=coalesce(o.max_chairs,p.max_chairs);
    p.monthly_tickets:=coalesce(o.monthly_tickets,p.monthly_tickets);
  end if;
  return p;
end $$;


-- subscription_v2.capture_invoice_version: copied from 20261216041724_subscription_v2_per_shop_routing.sql
create or replace function subscription_v2.capture_invoice_version() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare p public.plans; rev int; observed jsonb; o public.shop_plan_overrides;
begin
  if new.kind = 'quota_addon' then return new; end if;
  select * into p from public.plans where key=new.plan;
  if subscription_v2.is_v2_shop(new.shop_id) then
    rev:=subscription_v2.offer_revision(new.plan);
    select v.snapshot into observed from subscription_v2.plan_versions v where v.plan_key=new.plan and v.revision=rev;
    select * into o from public.shop_plan_overrides where shop_id=new.shop_id;
    if found then
      observed:=observed||jsonb_build_object('max_staff',coalesce(o.max_staff,(observed->>'max_staff')::int),
        'max_chairs',coalesce(o.max_chairs,(observed->>'max_chairs')::int),
        'monthly_tickets',coalesce(o.monthly_tickets,(observed->>'monthly_tickets')::int));
    end if;
  else
    select v.revision into rev from subscription_v2.plan_versions v
      where v.plan_key=new.plan and v.revision=1 and v.snapshot=to_jsonb(p);
    observed:=to_jsonb(public.plan_for_shop(new.shop_id,new.plan));
  end if;
  insert into subscription_v2.invoice_versions(invoice_id,plan_key,catalog_revision,observed_plan,quote_core,source)
    values(new.id,new.plan,rev,observed,subscription_v2.invoice_quote_core(new),'checkout_observed');
  return new;
end $$;

