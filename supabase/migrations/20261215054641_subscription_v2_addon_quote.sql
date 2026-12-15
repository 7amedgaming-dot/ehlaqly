-- V2 phase 05 part 1: private, server-priced add-on quote for a single shop/cycle.
-- Preview only: no order, invoice, payment or quota credit is created.
-- No public RPC or commercial activation.
create function subscription_v2.quote_quota_addon(p_shop uuid,p_quantity integer,p_at timestamptz)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog as $$
declare price_ integer; base_ integer; plan_ text; anchor_ timestamptz; cs date; ce date;
begin
  if p_at is null or p_shop is null or p_quantity is null then
    raise exception 'اختار المحل وعدد الحجوزات.' using errcode='22023';
  end if;
  select a.egp into price_ from subscription_v2.quota_addon_options a
    where a.quantity=p_quantity and a.state='draft';
  if not found then raise exception 'إضافة الحجوزات دي مش موجودة.' using errcode='22023'; end if;
  if not exists(select 1 from public.shops s where s.id=p_shop and s.deleted_at is null) then
    raise exception 'المحل مش متاح.' using errcode='22023';
  end if;
  plan_ := (public.effective_subscription(p_shop,p_at)).plan;
  base_ := public.ticket_limit(p_shop,p_at);
  if plan_ is null or plan_='system' or base_ is null or base_<=0 then
    raise exception 'إضافة الحجوزات مش متاحة للباقة دي.' using errcode='22023';
  end if;
  anchor_ := subscription_v2.quota_anchor(p_shop,p_at);
  if anchor_ is null then raise exception 'دورة الاشتراك مش متاحة.' using errcode='22023'; end if;
  cs := subscription_v2.quota_cycle_start(p_shop,p_at);
  ce := subscription_v2.cycle_day((cs+interval '1 month')::date,
    extract(day from anchor_ at time zone 'Africa/Cairo')::int);
  return jsonb_build_object('shop_id',p_shop,'quantity',p_quantity,'egp',price_,
    'currency','EGP','cycle_start',cs,'cycle_end_exclusive',ce,
    'quoted_at',p_at,'orderable',false,'status','draft');
end $$;
revoke all on function subscription_v2.quote_quota_addon(uuid,integer,timestamptz)
  from public,anon,authenticated,service_role;
