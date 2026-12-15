-- V2 phase 05 part 2 (#501 item 2): booking add-on orders and their settlement.
-- An owner orders N extra bookings for ONE shop (a branch is its own shop) and the
-- current quota cycle only. The order is an immutable private snapshot (quantity,
-- price, cycle) next to a normal plan invoice row of kind 'quota_addon', paid by
-- the existing manual transfer (sender number + receipt picture) and confirmed by
-- the team (admin_confirm_payment → settle_invoice).
-- Settlement grants the credit exactly once (grant key = invoice id), never renews
-- or changes the plan, never opens temporary days, and refuses if the cycle the
-- owner paid for already ended (the team rejects/refunds instead).
-- Release gate OFF: ordering is refused, so production behaviour does not change.

alter table invoices drop constraint invoices_kind_check;
alter table invoices add constraint invoices_kind_check check (kind in ('plan', 'branches', 'quota_addon'));

create table subscription_v2.quota_addon_orders (
  invoice_id uuid primary key references public.invoices(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  quantity integer not null references subscription_v2.quota_addon_options(quantity),
  egp integer not null check (egp > 0),
  cycle_start date not null,
  cycle_end_exclusive date not null check (cycle_end_exclusive > cycle_start),
  ordered_by uuid not null,
  created_at timestamptz not null default statement_timestamp()
);
create index quota_addon_orders_shop on subscription_v2.quota_addon_orders(shop_id, cycle_start);
alter table subscription_v2.quota_addon_orders enable row level security;
revoke all on subscription_v2.quota_addon_orders from public, anon, authenticated, service_role;

create function subscription_v2.reject_addon_order_update() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  raise exception 'Add-on orders are immutable' using errcode = '55000';
end $$;
revoke all on function subscription_v2.reject_addon_order_update() from public, anon, authenticated, service_role;
create trigger quota_addon_orders_immutable before update on subscription_v2.quota_addon_orders
  for each row execute function subscription_v2.reject_addon_order_update();

/** Owner: order extra bookings for this shop's current cycle, paid by transfer like a plan. */
create function public.quota_addon_order(p_shop uuid, p_quantity integer, p_method text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; s subscriptions; inv invoices; t jsonb := pay_targets(); egp int;
begin
  perform require_owner(p_shop);
  if not exists (select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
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
revoke all on function public.quota_addon_order(uuid, integer, text) from public, anon;
grant execute on function public.quota_addon_order(uuid, integer, text) to authenticated;

-- live version: 20261212142303_subscription_v2_versioned_offers.sql; an add-on invoice keeps its own
-- snapshot in quota_addon_orders, it is not a plan version observation
create or replace function subscription_v2.capture_invoice_version() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare p public.plans; rev int; observed jsonb; o public.shop_plan_overrides;
begin
  if new.kind = 'quota_addon' then return new; end if;
  select * into p from public.plans where key=new.plan;
  if exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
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
revoke all on function subscription_v2.capture_invoice_version() from public,anon,authenticated,service_role;

-- live version: 20261212135837_subscription_v2_invoice_versions.sql; an add-on invoice is checked
-- against its own order snapshot in settle_invoice instead
create or replace function subscription_v2.guard_invoice_version() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare v subscription_v2.invoice_versions;
begin
  if old.status is distinct from 'pending' or new.status is distinct from 'paid'
     or new.kind = 'quota_addon'
     or not exists(select 1 from subscription_v2.release_gate where singleton and v2_enabled)
  then return new; end if;
  select * into v from subscription_v2.invoice_versions where invoice_id=old.id;
  if not found or v.catalog_revision is null
     or v.quote_core is distinct from subscription_v2.invoice_quote_core(old)
     or v.quote_core is distinct from subscription_v2.invoice_quote_core(new)
  then raise exception 'راجع شروط طلب الدفع قبل التأكيد.' using errcode='P0001',hint='invoice_version_review'; end if;
  return new;
end $$;
revoke all on function subscription_v2.guard_invoice_version()
  from public,anon,authenticated,service_role;

-- live version: 20261212000328_manual_pay_settings.sql; paying for extra bookings never opens a locked shop
create or replace function invoice_temp_activation() returns trigger
language plpgsql security definer set search_path = public as $$
declare s subscriptions; d int := coalesce((manual_pay_cfg() ->> 'temp_days')::int, 7);
begin
  if new.status <> 'pending' or new.submitted_at is null or old.submitted_at is not null then return new; end if;
  if new.kind = 'quota_addon' then return new; end if;
  select * into s from subscriptions where shop_id = new.shop_id for update;
  if s.shop_id is null or s.temp_used_at is not null then return new; end if;
  if sub_state(new.shop_id) in ('trial', 'active', 'grace') then return new; end if;
  update subscriptions set temp_until = now() + make_interval(days => d), temp_used_at = now(), temp_invoice = new.id, updated_at = now()
    where shop_id = new.shop_id;
  perform notify_user((select owner_id from shops where id = new.shop_id), new.shop_id, 'info', 'المحل اتفتح مؤقتًا ' || days_label_ar(d),
    'بعتنا التحويل للمراجعة. المحل شغال ' || days_label_ar(d) || ' لحد ما الإدارة تأكد الدفعة. الفتح المؤقت ده مرة واحدة بس.');
  return new;
end $$;

-- live version: 20261215045941_subscription_v2_plan_change_paid_version.sql; adds the add-on branch:
-- the credit for the ordered cycle, exactly once, and nothing else changes
create or replace function settle_invoice(p_invoice uuid, p_ok boolean, p_provider_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices; st text; cur subscriptions; frm timestamptz; until_ timestamptz; extra int;
        ao subscription_v2.quota_addon_orders;
begin
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  if inv.status <> 'pending' then return; end if;
  if not p_ok then
    update invoices set status = 'failed', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref) where id = inv.id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'warn', 'الدفع ماتمش',
      'جرّب تاني أو استخدم طريقة دفع تانية. باقتك ما اتغيرتش.');
    return;
  end if;
  if inv.kind = 'quota_addon' then
    select * into ao from subscription_v2.quota_addon_orders where invoice_id = inv.id;
    if ao.invoice_id is null or ao.shop_id <> inv.shop_id or ao.egp <> inv.egp then
      raise exception 'راجع شروط طلب الدفع قبل التأكيد.' using errcode = 'P0001', hint = 'invoice_version_review';
    end if;
    if subscription_v2.quota_cycle_start(inv.shop_id, now()) is distinct from ao.cycle_start then
      raise exception 'دورة الحجوزات اللي اتطلبت لها الإضافة خلصت. ارفض الدفعة ورجّع الفلوس، والمحل يطلب إضافة جديدة.'
        using errcode = 'P0001', hint = 'addon_cycle_ended';
    end if;
    update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
      period_start = now(), period_end = ao.cycle_end_exclusive::timestamp at time zone 'Africa/Cairo' where id = inv.id;
    insert into subscription_v2.quota_credit_grants (purchase_id, shop_id, cycle_start, quantity, granted_at)
      values (inv.id, inv.shop_id, ao.cycle_start, ao.quantity, now())
      on conflict (purchase_id) do nothing;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتضافت حجوزات لباقتك',
      format('اتضاف %s حجز لرصيد المحل لحد نهاية الدورة الحالية.', ao.quantity));
    return;
  end if;
  if inv.kind = 'branches' then
    update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
      period_start = now(), period_end = inv.change_from_end where id = inv.id;
    update shops set branch_paid_until = greatest(coalesce(branch_paid_until, '-infinity'), inv.change_from_end)
      where id = any (inv.branch_ids) and main_shop_id = inv.shop_id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفعت رسوم الفروع',
      'الفروع اشتغلت لحد نهاية اشتراك المحل الرئيسي.');
    return;
  end if;
  st := sub_state(inv.shop_id);
  select * into cur from subscriptions where shop_id = inv.shop_id for update;
  perform require_downgrade_staff_limit(inv.shop_id, inv.plan, inv.id);
  if inv.plan_change is not null then
    if cur.next_plan_invoice is not null or cur.plan is distinct from inv.change_from_plan then
      raise exception 'الباقة اتغيّرت بعد الطلب. راجع الدفعة قبل التأكيد.' using errcode = 'P0001';
    end if;
    extra := greatest(0, coalesce(inv.free_months, 1) - 1);
    if inv.plan_change = 'upgrade' then
      if cur.period_end is distinct from inv.change_from_end or now() >= cur.period_end then
        raise exception 'الفترة اللي اتحسبت عليها الترقية اتغيّرت. راجع الدفعة قبل التأكيد.' using errcode = 'P0001';
      end if;
      frm := now();
      until_ := cur.period_end + make_interval(months => case when inv.free_months is null then 0 else extra + 1 end);
    else
      frm := greatest(now(), cur.period_end);
      until_ := add_period(frm, inv.cycle) + make_interval(months => extra);
    end if;
    update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
      period_start = frm, period_end = until_ where id = inv.id;
    if inv.plan_change = 'downgrade' and frm > now() then
      update subscriptions set next_plan_invoice = inv.id, auto_renew = false, renew_approved_at = null, updated_at = now()
        where shop_id = inv.shop_id;
      perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok',
        'اتدفع الاشتراك', 'الباقة الجديدة هتبدأ بعد نهاية الباقة الحالية.');
    else
      update subscriptions set plan = inv.plan, cycle = inv.cycle, status = 'active',
        period_end = until_, auto_renew = false, renew_approved_at = null, updated_at = now() where shop_id = inv.shop_id;
      perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', manual_pay_text(inv.provider, 'msg_confirmed', 'باقتك اتفعلت.'));
      perform shop_rewards_apply(inv.shop_id);
    end if;
    return;
  end if;
  -- A renewal or a paid plan starts after the current paid period, a payment during the free month after the
  -- free month (with any reward months added to it); an ended plan starts now.
  frm := case when st in ('active', 'grace') and cur.period_end is not null then greatest(now(), cur.period_end)
              when st = 'trial' and cur.trial_ends_at is not null then greatest(now(), cur.trial_ends_at)
              else now() end;
  update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
                      period_start = frm, period_end = add_period(frm, inv.cycle)
    where id = inv.id
    returning * into inv;
  insert into subscriptions (shop_id, plan, cycle, status, period_end, auto_renew, renew_approved_at, updated_at)
  values (inv.shop_id, inv.plan, inv.cycle, 'active', add_period(frm, inv.cycle), inv.auto_renew, case when inv.auto_renew then now() end, now())
  on conflict (shop_id) do update set plan = excluded.plan, cycle = excluded.cycle, status = 'active', trial_ends_at = null,
    period_end = excluded.period_end, auto_renew = excluded.auto_renew, renew_approved_at = excluded.renew_approved_at, updated_at = now();
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', manual_pay_text(inv.provider, 'msg_confirmed', 'باقتك اتفعلت.'));
  perform shop_invite_reward(inv);
  perform shop_rewards_apply(inv.shop_id);
end $$;
