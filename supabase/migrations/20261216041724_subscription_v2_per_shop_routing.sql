-- Subscription V2 for new shops only (#501, owner 2026-12-16): route every
-- billing path by the shop's own enrollment (billing root) instead of the global
-- release_gate.v2_enabled switch. A shop without a marker in
-- subscription_v2.shop_enrollments stays on the exact legacy path even if the
-- global switch were ever turned on. Enrollment is still locked off
-- (enrollment_not_launched), so no live shop changes behaviour.
-- Function bodies are copied from the latest definitions (db-map); only the
-- gate expression (and the shop-aware quote helper) changed.

create function subscription_v2.shop_plan_quote(p_shop uuid, p_plan text, p_cycle text) returns jsonb
language plpgsql stable security invoker set search_path = pg_catalog as $$
begin
  if subscription_v2.is_v2_shop(p_shop) then
    return subscription_v2.quote_version(p_plan, subscription_v2.selected_offer_revision(p_plan), p_cycle, now());
  end if;
  return public.plan_quote(p_plan, p_cycle);
end $$;
revoke all on function subscription_v2.shop_plan_quote(uuid, text, text) from public, anon, authenticated, service_role;

-- public.plan_quote: copied from 20261212142303_subscription_v2_versioned_offers.sql (V2 branch removed: shopless quotes are legacy only)
create or replace function public.plan_quote(p_plan text,p_cycle text) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare pl plans; fixed_rate constant numeric:=50; full_ int; intro numeric;
begin
  select * into pl from plans where key=p_plan and active;
  if pl.key is null then raise exception 'الباقة دي مش موجودة.' using errcode='P0001'; end if;
  if p_cycle not in ('month','year') then raise exception 'المدة مش مظبوطة.' using errcode='P0001'; end if;
  full_:=case when p_cycle='year' then pl.usd*10 else pl.usd end;
  intro:=round(pl.usd*(100-pl.discount_pct)/100.0,2);
  return jsonb_build_object('plan',pl.key,'name',pl.name,'cycle',p_cycle,'usd',full_,'usd_full',full_,'discount_pct',0,
    'intro_pct',case when p_cycle='month' then pl.discount_pct else 0 end,
    'intro_usd',case when p_cycle='month' then intro end,'egp_per_usd',fixed_rate,'rate_date',now(),
    'egp',(full_*fixed_rate)::int,'egp_full',(full_*fixed_rate)::int,
    'intro_egp',case when p_cycle='month' then (ceil(intro*fixed_rate/5)*5)::int end,
    'period_end',add_period(now(),p_cycle));
end $$;

-- public.plan_quote_for: copied from 20261215171232_admin_free_days_shop_discount.sql
create or replace function plan_quote_for(p_shop uuid, p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q jsonb := subscription_v2.shop_plan_quote(p_shop, p_plan, p_cycle); first_ boolean; deal int; price int;
begin
  first_ := p_cycle = 'month' and not exists (select 1 from invoices where shop_id = p_shop and status = 'paid');
  if first_ and (q->>'intro_pct')::int > 0 then
    q := q || jsonb_build_object('usd', ceil((q->>'intro_usd')::numeric)::int, 'egp', (q->>'intro_egp')::int,
                                 'discount_pct', (q->>'intro_pct')::int, 'first_month', true);
  else
    q := q || jsonb_build_object('first_month', false);
  end if;
  if p_cycle = 'month' then
    select deal_pct into deal from subscriptions where shop_id = p_shop and deal_months_left > 0;
    price := round((q->>'egp_full')::int * (100 - deal) / 100.0)::int;
    if price < (q->>'egp')::int then
      q := q || jsonb_build_object('base_egp', (q->>'egp')::int, 'base_usd', (q->>'usd')::int, 'base_pct', (q->>'discount_pct')::int,
        'egp', price, 'usd', round((q->>'usd_full')::int * (100 - deal) / 100.0)::int, 'discount_pct', deal, 'shop_pct', deal,
        'intro_egp', null, 'first_month', false);
    end if;
  end if;
  return q;
end $$;

-- public.plan_change_quote: copied from 20261215171232_admin_free_days_shop_discount.sql
create or replace function plan_change_quote(p_shop uuid, p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; q jsonb; target_rank int; current_rank int;
  paid_from timestamptz; cycle_length numeric; remaining numeric; difference int; current_full int;
begin
  perform require_owner(p_shop);
  q := plan_quote_for(p_shop, p_plan, p_cycle);
  s := effective_subscription(p_shop, now());
  if s.status is distinct from 'active' or s.period_end is null or s.period_end <= now() or s.plan = p_plan then
    return q;
  end if;
  select sort into target_rank from plans where key = p_plan;
  select sort into current_rank from plans where key = s.plan;
  if target_rank < current_rank then
    return q || jsonb_build_object('kind', 'downgrade', 'effective_at', s.period_end);
  end if;
  if p_cycle is distinct from s.cycle then
    return q || jsonb_build_object('kind', 'upgrade', 'requires_cycle', s.cycle, 'egp', null);
  end if;
  select min(period_start) into paid_from from invoices
    where shop_id = p_shop and status = 'paid' and period_end > now()
      and plan_change is distinct from 'upgrade';
  cycle_length := extract(epoch from (s.period_end -
    (s.period_end - case s.cycle when 'year' then interval '1 year' else interval '1 month' end)));
  remaining := greatest(0, extract(epoch from (s.period_end - greatest(now(), paid_from))));
  if subscription_v2.is_v2_shop(p_shop) then
    select (i.usd_full * i.egp_per_usd)::int into current_full
    from shops b
    join subscription_v2.paid_periods x on x.shop_id = coalesce(b.main_shop_id, b.id) and x.valid_from <= now()
    join invoices i on i.id = x.invoice_id and i.status = 'paid'
    where b.id = p_shop and x.plan_key = s.plan and i.cycle = s.cycle
    order by x.valid_from desc, x.settled_at desc, x.invoice_id desc limit 1;
  end if;
  current_full := coalesce(current_full, ((subscription_v2.shop_plan_quote(p_shop, s.plan, s.cycle))->>'egp_full')::int);
  difference := ceil(greatest(0, (q->>'egp_full')::int - current_full) * remaining / cycle_length);
  -- the difference to pay is a share of the full prices: the shop's own discount is for a whole month only
  return (q - array['base_egp', 'base_usd', 'base_pct', 'shop_pct']) || jsonb_build_object('kind', 'upgrade', 'effective_at', now(), 'period_end', s.period_end,
                                 'egp', difference, 'usd', round(difference / (q->>'egp_per_usd')::numeric),
                                 'discount_pct', 0, 'first_month', false);
end $$;

-- public.plan_checkout: copied from 20261116000000_billing.sql
create or replace function plan_checkout(p_shop uuid, p_plan text, p_cycle text, p_auto_renew boolean, p_approved boolean, p_key text)
returns uuid language plpgsql security definer set search_path = public as $$
declare q jsonb; inv uuid;
begin
  perform require_owner(p_shop);
  if not coalesce(p_approved, false) then raise exception 'لازم توافق على المبلغ وموعد التجديد الأول.' using errcode = 'P0001'; end if;
  if p_key is null or length(p_key) not between 8 and 64 then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  select id into inv from invoices where idempotency_key = p_key and shop_id = p_shop;
  if inv is not null then return inv; end if;
  q := subscription_v2.shop_plan_quote(p_shop, p_plan, p_cycle);
  if q->>'egp' is null then raise exception 'سعر الدولار لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = p_shop for update;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';
  insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, auto_renew, idempotency_key)
  values (p_shop, p_plan, p_cycle, (q->>'usd')::int, (q->>'egp_per_usd')::numeric, (q->>'rate_date')::timestamptz, (q->>'egp')::int,
          coalesce(p_auto_renew, false), p_key)
  returning id into inv;
  return inv;
end $$;

-- public.billing_tick: copied from 20261216000500_subscription_v2_cutover.sql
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
    q := subscription_v2.shop_plan_quote(r.shop_id, r.plan, r.cycle);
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

-- public.require_downgrade_staff_limit: copied from 20261215045941_subscription_v2_plan_change_paid_version.sql
create or replace function require_downgrade_staff_limit(p_shop uuid, p_plan text, p_invoice uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare staff_limit int; workers int;
begin
  select (plan_for_shop(p_shop, target.key)).max_staff into staff_limit
  from subscriptions s
  join plans current_plan on current_plan.key = s.plan
  join plans target on target.key = p_plan
  where s.shop_id = p_shop and s.status <> 'trial' and s.period_end is not null
    and target.sort < current_plan.sort;
  if staff_limit is null then return; end if;
  if p_invoice is not null and subscription_v2.is_v2_shop(p_shop) then
    select coalesce(o.max_staff, (v.observed_plan->>'max_staff')::int) into staff_limit
    from subscription_v2.invoice_versions v
    join invoices i on i.id = v.invoice_id and i.shop_id = p_shop and i.plan = p_plan
    left join shop_plan_overrides o on o.shop_id = i.shop_id
    where v.invoice_id = p_invoice;
    if not found then raise exception 'راجع شروط طلب الدفع قبل التأكيد.' using errcode = 'P0001', hint = 'invoice_version_review'; end if;
  end if;

  select count(*) into workers
  from chairs c
  left join acc_staff a on a.chair_id = c.id
  where c.shop_id = p_shop
    and (a.status in ('active', 'leave') or (a.chair_id is null and c.profile_id is not null));

  if workers > staff_limit then
    raise exception 'عدد العمال الحالي (%) أكتر من حد الباقة الجديدة (%). قلّل العدد قبل تخفيض الباقة.', workers, staff_limit
      using errcode = 'P0001', hint = 'plan_limit';
  end if;
end $$;

-- subscription_v2.scheduled_staff_limit: copied from 20261215003700_subscription_v2_scheduled_staff.sql
create or replace function subscription_v2.scheduled_staff_limit(p_shop uuid, p_invoice uuid, p_plan text)
returns int language plpgsql stable security invoker set search_path=pg_catalog as $$
declare n int;
begin
  if subscription_v2.is_v2_shop(p_shop) then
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

-- subscription_v2.plan_for_shop_at: copied from 20261212175901_subscription_v2_paid_periods.sql
create or replace function subscription_v2.plan_for_shop_at(p_shop uuid,p_plan text,p_at timestamptz)
returns public.plans language plpgsql stable security invoker set search_path=pg_catalog as $$
declare p public.plans; o public.shop_plan_overrides;
begin
  if subscription_v2.is_v2_shop(p_shop) then
    p:=subscription_v2.paid_plan_at(p_shop,p_plan,p_at);
    if p.key is null then p:=subscription_v2.pinned_plan(p_shop,p_plan,p_at); end if;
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

-- subscription_v2.record_paid_period: copied from 20261212175901_subscription_v2_paid_periods.sql
create or replace function subscription_v2.record_paid_period() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare v subscription_v2.invoice_versions;
begin
  if old.status is distinct from 'pending' or new.status is distinct from 'paid'
     or new.kind is distinct from 'plan'
     or not subscription_v2.is_v2_shop(new.shop_id)
  then return new; end if;
  select * into v from subscription_v2.invoice_versions where invoice_id=new.id;
  if not found or v.catalog_revision is null or v.plan_key<>new.plan
     or new.period_start is null or new.period_end is null or new.period_end<=new.period_start
     or new.settled_at is null
     or v.quote_core is distinct from subscription_v2.invoice_quote_core(new)
  then raise exception 'راجع شروط طلب الدفع قبل التأكيد.' using errcode='P0001',hint='invoice_version_review'; end if;
  insert into subscription_v2.paid_periods(invoice_id,shop_id,plan_key,revision,valid_from,valid_until,settled_at)
    values(new.id,new.shop_id,new.plan,v.catalog_revision,new.period_start,new.period_end,new.settled_at);
  return new;
end $$;

-- subscription_v2.capture_invoice_version: copied from 20261215213815_subscription_v2_addon_orders.sql
create or replace function subscription_v2.capture_invoice_version() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare p public.plans; rev int; observed jsonb; o public.shop_plan_overrides;
begin
  if new.kind = 'quota_addon' then return new; end if;
  select * into p from public.plans where key=new.plan;
  if subscription_v2.is_v2_shop(new.shop_id) then
    rev:=subscription_v2.selected_offer_revision(new.plan);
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

-- subscription_v2.guard_invoice_version: copied from 20261215213815_subscription_v2_addon_orders.sql
create or replace function subscription_v2.guard_invoice_version() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare v subscription_v2.invoice_versions;
begin
  if old.status is distinct from 'pending' or new.status is distinct from 'paid'
     or new.kind = 'quota_addon'
     or not subscription_v2.is_v2_shop(old.shop_id)
  then return new; end if;
  select * into v from subscription_v2.invoice_versions where invoice_id=old.id;
  if not found or v.catalog_revision is null
     or v.quote_core is distinct from subscription_v2.invoice_quote_core(old)
     or v.quote_core is distinct from subscription_v2.invoice_quote_core(new)
  then raise exception 'راجع شروط طلب الدفع قبل التأكيد.' using errcode='P0001',hint='invoice_version_review'; end if;
  return new;
end $$;

-- public.quota_addon_order: copied from 20261215213815_subscription_v2_addon_orders.sql
create or replace function public.quota_addon_order(p_shop uuid, p_quantity integer, p_method text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; s subscriptions; inv invoices; t jsonb := pay_targets(); egp int;
begin
  perform require_owner(p_shop);
  if not subscription_v2.is_v2_shop(p_shop) then
    raise exception 'إضافة الحجوزات لسه مش متاحة.' using errcode = 'P0001', hint = 'addon_unavailable';
  end if;
  perform 1 from shops where id = p_shop for update;
  -- Paid plans only: an add-on paid during the free trial would count as the shop's first payment
  -- (first-month discount, new-shop coupons, referral review). A branch follows its main shop.
  if sub_state((select coalesce(main_shop_id, id) from shops where id = p_shop), now()) not in ('active', 'grace') then
    raise exception 'إضافة الحجوزات متاحة بعد ما تدفع اشتراك الباقة.' using errcode = 'P0001', hint = 'addon_unavailable';
  end if;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  if p_method is null or p_method not in ('vodafone_cash', 'instapay') then
    raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001';
  end if;
  if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
    raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
  end if;
  begin
    q := subscription_v2.quote_quota_addon(p_shop, p_quantity, now());
  exception when sqlstate '22023' then
    raise exception 'إضافة الحجوزات مش متاحة للمحل ده دلوقتي.' using errcode = 'P0001', hint = 'addon_unavailable';
  end;
  egp := (q->>'egp')::int;
  s := effective_subscription(p_shop, now());
  -- An unpaid older add-on order is replaced; plan and branch orders are left alone.
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending' and kind = 'quota_addon';
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider,
                        idempotency_key, kind)
  values (p_shop, s.plan, 'month', round(egp / 50.0)::int, round(egp / 50.0)::int, 0, 50, now(), egp, p_method,
          'addon-' || gen_random_uuid(), 'quota_addon')
  returning * into inv;
  insert into subscription_v2.quota_addon_orders (invoice_id, shop_id, quantity, egp, cycle_start, cycle_end_exclusive, ordered_by)
  values (inv.id, p_shop, p_quantity, egp, (q->>'cycle_start')::date, (q->>'cycle_end_exclusive')::date, auth.uid());
  return to_jsonb(inv) || jsonb_build_object('quantity', p_quantity, 'cycle_start', q->'cycle_start',
    'cycle_end_exclusive', q->'cycle_end_exclusive', 'targets', t);
end $$;

-- public.take_tickets: copied from 20261212175902_subscription_v2_quota_capacity.sql
create or replace function public.take_tickets(p_shop uuid, p_n integer, p_now timestamp with time zone DEFAULT now())
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare lim int := ticket_limit(p_shop, p_now); used int; mk text := month_key(p_now); owner uuid;
begin
  if subscription_v2.is_v2_shop(p_shop) then
    return subscription_v2.take_quota(p_shop,p_n,p_now);
  end if;
  if p_n < 1 then return null; end if;
  if lim = 0 then
    return 'اشتراك المحل في احلقلي خلص. الأدوار الحالية شغالة، بس مينفعش تضيف تذاكر جديدة قبل ما تجدد من «الاشتراك».';
  end if;
  insert into shop_usage (shop_id, month, tickets) values (p_shop, mk, 0) on conflict (shop_id, month) do nothing;
  select tickets into used from shop_usage where shop_id = p_shop and month = mk for update;
  if lim is not null and used + p_n > lim then
    return case when lim - used > 0
      then format('فاضل في باقتك %s تذكرة بس الشهر ده، والطلب محتاج %s. الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».', lim - used, p_n)
      else format('وصلت لحد باقتك الشهري (%s تذكرة). الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».', lim) end;
  end if;
  update shop_usage set tickets = tickets + p_n where shop_id = p_shop and month = mk;
  if lim is not null then
    select owner_id into owner from shops where id = p_shop;
    if used < lim and used + p_n >= lim then
      perform notify_user(owner, p_shop, 'warn', 'باقتك اتملت الشهر ده',
        format('استخدمت %s من %s تذكرة. الطلبات الجديدة مش هتتقبل غير لما ترقّي الباقة أو يبدأ الشهر الجديد.', used + p_n, lim));
    elsif used < lim * 0.9 and used + p_n >= lim * 0.9 then
      perform notify_user(owner, p_shop, 'warn', 'استخدمت 90% من باقتك',
        format('استخدمت %s من %s تذكرة الشهر ده. لما توصل للحد مش هتقدر تضيف تذاكر جديدة.', used + p_n, lim));
    elsif used < lim * 0.8 and used + p_n >= lim * 0.8 then
      perform notify_user(owner, p_shop, 'info', 'استخدمت 80% من باقتك', format('%s من %s تذكرة الشهر ده.', used + p_n, lim));
    end if;
  end if;
  return null;
end $function$
;

-- public.book: copied from 20261212175902_subscription_v2_quota_capacity.sql
create or replace function public.book(p_shop uuid, p_members jsonb, p_pref_chair uuid DEFAULT NULL::uuid, p_mode text DEFAULT 'walk'::text, p_travel_min integer DEFAULT 10, p_request_id text DEFAULT NULL::text, p_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  booking_day date := (now() at time zone 'Africa/Cairo')::date; booking_number int;
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}';
  member_services jsonb; worker uuid; own_workers uuid[]; workers uuid[] := '{}';
  slot_state text; durations int[] := '{}';
  prev jsonb; res jsonb; nos int[]; auto boolean := false; slot timestamptz;
begin
  select * into p from profiles where id = u for update;     -- one booking at a time per customer
  if p.id is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  if coalesce(p.phone, '') = '' or length(trim(p.full_name)) < 2 then
    raise exception 'اكتب اسمك ورقم موبايلك الأول.' using errcode = 'P0001';
  end if;
  if p_request_id is not null then
    select result into prev from booking_requests where request_id = p_request_id and customer_id = u;
    if prev is not null then return prev; end if;
  end if;
  if exists (select 1 from tickets where customer_id = u and (status in ('requested', 'booked', 'queued', 'called', 'serving') or (status = 'done' and not checkout_managed))) then
    raise exception 'عندك حجز شغال بالفعل.' using errcode = 'P0001', hint = 'booking_active';
  end if;
  if jsonb_typeof(p_members) is distinct from 'array' or jsonb_array_length(p_members) not between 1 and 5 then
    raise exception 'عدد الأفراد من 1 لـ 5.' using errcode = 'P0001';
  end if;
  if p_mode not in ('walk', 'car') then raise exception 'طريقة المجي مش مظبوطة.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  perform enforce_guest_booking_limits(p_shop, p.phone, p_at);
  if not shop_bookable(p_shop) then raise exception 'المحل ده مش بياخد حجوزات من احلقلي دلوقتي.' using errcode = 'P0001'; end if;
  if shop_bookings_paused(p_shop) then
    raise exception 'المحل موقف الحجز من احلقلي شوية. تقدر تروح المحل على طول أو تحجز بعدين.' using errcode = 'P0001', hint = 'bookings_paused';
  end if;
  n := jsonb_array_length(p_members);
  if subscription_v2.is_v2_shop(p_shop)
    and not subscription_v2.quota_available(p_shop,n,now()) then
    raise exception 'الحجز الأونلاين غير متاح مؤقتًا في هذا المحل.' using errcode='P0001',hint='plan_limit';
  end if;
  if p_at is null then
    if not s.is_open then raise exception 'المحل مقفول دلوقتي. تقدر تختار ميعاد بعدين.' using errcode = 'P0001'; end if;
  else
    slot := appt_start(p_at);
    if slot < now() + make_interval(mins => s.book_lead_min) or slot > now() + make_interval(days => s.book_ahead_days) then
      raise exception 'اختار ميعاد بعد % دقيقة على الأقل، وفي خلال % يوم.', s.book_lead_min, s.book_ahead_days using errcode = 'P0001';
    end if;

  end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
  booking_number := reserve_booking_number(p_shop, booking_day);
  for m in select value from jsonb_array_elements(p_members) loop
    i := i + 1;
    -- R9.10: a person can choose no services. Each selected service needs a price and a duration.
    member_services := case when jsonb_typeof(m) = 'object' then coalesce(m->'services', '[]'::jsonb) else m end;
    if jsonb_typeof(member_services) is distinct from 'array' then
      raise exception 'الخدمات مش مظبوطة.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(distinct x), '{}') into keys from jsonb_array_elements_text(member_services) x;
    worker := p_pref_chair;
    if jsonb_typeof(m) = 'object' then
      worker := (m->>'chair_id')::uuid;
      select coalesce(array_agg(distinct c.chair_id), '{}') into own_workers
      from service_catalog c where c.shop_id = p_shop and c.key = any(keys) and c.chair_id is not null;
      if cardinality(own_workers) > 1 or (worker is not null and own_workers[1] is distinct from worker and cardinality(own_workers) > 0) then
        raise exception 'اختار خدمات لنفس الحلاق لكل فرد.' using errcode = 'P0001';
      end if;
      worker := coalesce(worker, own_workers[1]);
      if worker is not null and not exists (select 1 from chairs where id = worker and shop_id = p_shop) then
        raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
      end if;
    end if;
    dur := 0; price := 0;
    foreach k in array keys loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
      if coalesce(svc_price(s, k), 0) <= 0 or coalesce(svc_minutes(p_shop, k), 0) <= 0 then
        raise exception 'الخدمة دي لسه ملهاش سعر أو مدة في المحل. اختار خدمة تانية.' using errcode = 'P0001', hint = 'service_unpriced';
      end if;
      dur := dur + svc_minutes(p_shop, k);
      price := price + svc_price_for(s, k, worker);   -- R13.5: the chosen barber's own price, if set
    end loop;
    price := coalesce(bundle_price(p_shop, keys), price);   -- R13.5: exactly a bundle's services → the bundle's price
    workers := array_append(workers, worker);
    durations := array_append(durations, case when dur > 0 then dur else 30 end);
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at, scheduled_at, checkout_managed, booking_no, booking_day)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            case when dur > 0 then dur else 30 end, price, worker, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now(), slot, cardinality(keys) = 0, booking_number, booking_day)
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;

  -- The same availability calculation as the customer calendar, while holding the shop lock.
  if slot is not null then
    slot_state := customer_slot_state(p_shop, slot, durations, workers, grp);
    if slot_state <> 'available' then
      if slot_state = 'unavailable' then
        raise exception 'الميعاد ده خارج مواعيد الحجز أو في وقت راحة المحل. اختار ساعة تانية.' using errcode = 'P0001', hint = 'shop_break';
      end if;
      if slot_state = 'worker_full' then
        raise exception 'الحلاق ده عنده حجز في الميعاد ده.' using errcode = 'P0001', hint = 'slot_full';
      end if;
      raise exception 'الميعاد ده اتملى. اختار ساعة تانية.' using errcode = 'P0001', hint = 'slot_full';
    end if;
  end if;

  if s.auto_accept and shop_has(p_shop, 'auto_accept') then
    begin
      nos := accept_request(grp);
      auto := true;
    exception when sqlstate 'P0001' then auto := false;   -- plan full (a business refusal): stays a request for the barber
    end;
  end if;

  if auto then
    perform notify_user(s.owner_id, p_shop, 'bell', case when slot is null then 'حجز جديد اتقبل تلقائي' else 'ميعاد جديد اتأكد تلقائي' end,
      format('%s حجز%s%s.', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end,
             case when slot is null then ' · رقم ' || array_to_string(array(select '#' || x from unnest(nos) x), ' و')
                  else ' يوم ' || to_char(slot at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI') end));
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids),
                              'status', case when slot is null then 'accepted' else 'booked' end, 'numbers', to_jsonb(nos));
  else
    perform notify_user(s.owner_id, p_shop, 'bell', case when slot is null then 'طلب حجز جديد' else 'طلب ميعاد جديد' end,
      format('%s عايز يحجز%s%s. اقبل أو ارفض من «الطلبات».', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end,
             case when slot is null then '' else ' يوم ' || to_char(slot at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI') end));
    perform notify_user(u, p_shop, 'info', 'طلبك اتبعت للمحل', 'الطلب قيد التأكيد لحد ما الحلاق يرد. هنبلغك أول ما يرد.');
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids), 'status', 'requested');
  end if;
  if p_request_id is not null then
    insert into booking_requests (request_id, customer_id, result) values (p_request_id, u, res);
  end if;
  return res;
end $function$
;
