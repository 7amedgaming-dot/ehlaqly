-- V2 phase 05b: immutable add-on order terms for a single shop and cycle.
-- Private preparation only. No invoice, transfer request, payment or credit is
-- created here. Existing public payment flows and hard-disabled gate stay intact.
create table subscription_v2.quota_addon_orders (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  request_id uuid not null,
  quantity integer not null references subscription_v2.quota_addon_options(quantity),
  egp integer not null check (egp>0),
  provider text not null check (provider in ('vodafone_cash','instapay')),
  cycle_start date not null,
  cycle_end_exclusive date not null,
  created_at timestamptz not null,
  unique (shop_id,request_id),
  check (cycle_end_exclusive>cycle_start),
  check ((created_at at time zone 'Africa/Cairo')::date>=cycle_start
    and (created_at at time zone 'Africa/Cairo')::date<cycle_end_exclusive)
);
alter table subscription_v2.quota_addon_orders enable row level security;
revoke all on subscription_v2.quota_addon_orders from public,anon,authenticated,service_role;

-- Do not allow editing historical commercial terms. Account erasure via shop
-- FK cascade remains supported; future payment state belongs in linked records.
create function subscription_v2.reject_quota_addon_order_update() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
  raise exception 'Add-on order terms are immutable' using errcode='55000';
end $$;
create trigger quota_addon_orders_immutable before update on subscription_v2.quota_addon_orders
  for each row execute function subscription_v2.reject_quota_addon_order_update();

-- Future trusted checkout caller must use the actual owner's live session.
-- Private invocation only. Serialize same-shop requests and replay the exact
-- original terms for a matching request ID. A replay never re-quotes an order.
create function subscription_v2.prepare_quota_addon_order(
  p_shop uuid,p_quantity integer,p_provider text,p_request uuid
) returns subscription_v2.quota_addon_orders
language plpgsql security invoker set search_path=pg_catalog as $$
declare o subscription_v2.quota_addon_orders; q jsonb; at_ timestamptz;
begin
  if p_shop is null or p_quantity is null or p_request is null or p_provider is null
     or p_provider not in ('vodafone_cash','instapay') then
    raise exception 'بيانات طلب الإضافة مش كاملة.' using errcode='22023';
  end if;
  perform public.require_owner(p_shop);
  if not exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
    raise exception 'شراء إضافات الحجوزات لسه مش متاح.' using errcode='55000';
  end if;
  perform 1 from public.shops where id=p_shop and deleted_at is null for update;
  if not found then raise exception 'المحل مش متاح.' using errcode='22023'; end if;
  select * into o from subscription_v2.quota_addon_orders where shop_id=p_shop and request_id=p_request;
  if found then
    if o.quantity is distinct from p_quantity or o.provider is distinct from p_provider then
      raise exception 'الطلب ده اتسجل ببيانات مختلفة.' using errcode='22023';
    end if;
    return o;
  end if;
  at_:=clock_timestamp();
  q:=subscription_v2.quote_quota_addon(p_shop,p_quantity,at_);
  insert into subscription_v2.quota_addon_orders
    (shop_id,request_id,quantity,egp,provider,cycle_start,cycle_end_exclusive,created_at)
  values (p_shop,p_request,p_quantity,(q->>'egp')::int,p_provider,
    (q->>'cycle_start')::date,(q->>'cycle_end_exclusive')::date,at_)
  returning * into o;
  return o;
end $$;
revoke all on function subscription_v2.reject_quota_addon_order_update(),
  subscription_v2.prepare_quota_addon_order(uuid,integer,text,uuid)
  from public,anon,authenticated,service_role;
