-- Offer change (owner, 2026-12-22). R19.8.
--  * The launch offer (free until 1 Feb 2027) takes shops registered up to the end of 30 Dec 2026, Cairo time.
--    Shops already on it keep their dates: nothing here shortens a running trial.
--  * From 31 Dec 2026: 7 free days on every plan, then the first paid month at 50% of the original price
--    (plan_quote_for already takes it from the list price). It switches by the clock, no job and no deploy.
--  * System Only, from now: 7 free days, no launch offer, no first-month discount, coupon, referral credit or shop deal.
--  * One free period and one first-month discount per owner. The owner is known by the account, or by the phone of
--    the account or the shop, closed shops included. Shops registered before this migration are not checked.

alter table subscriptions add column if not exists trial_started_at timestamptz;     -- the approval that started the free days
alter table subscriptions add column if not exists trial_offer_ends_at timestamptz;  -- on System: the end the shop gets back if it leaves System
comment on column subscriptions.trial_offer_ends_at is 'Trial end kept while the shop tries System Only (7 days); restored by shop_choose_tier.';

insert into app_settings (key, value, updated_at)
values ('launch_offer', jsonb_build_object('free_until', '2027-02-01', 'launch_on', '2026-12-31', 'trial_days', 7, 'once_from', now()), now())
on conflict (key) do update set updated_at = now(),
  value = app_settings.value || jsonb_build_object('launch_on', '2026-12-31', 'trial_days', 7, 'once_from', now());

create function offer_trial_days() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select (value->>'trial_days')::int from app_settings where key = 'launch_offer'), 7)
$$;

-- The free period a new shop gets now: {days} or, while the launch offer runs, {days, until, last_day}.
create function offer_trial(p_launch boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('days', offer_trial_days()) || case
    when p_launch and now() < d.launch_on and d.free_until > now() + make_interval(days => offer_trial_days())
      then jsonb_build_object('until', (d.free_until at time zone 'Africa/Cairo')::date,
                              'last_day', (d.launch_on at time zone 'Africa/Cairo')::date - 1)
    else '{}'::jsonb end
  from launch_offer_dates() d
$$;

create function offer_phone_key(p_phone text) returns text
language sql immutable set search_path = pg_catalog as $$
  select nullif(right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10), '')   -- 010… and +2010… are one phone
$$;

-- Did this owner already use the offer with another shop? p_paid: the first-month discount, otherwise the free period.
create function offer_used_elsewhere(p_shop uuid, p_paid boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from shops me
    join profiles mp on mp.id = me.owner_id
    join shops o on o.id <> me.id and o.main_shop_id is null
    join profiles op on op.id = o.owner_id
    where me.id = p_shop
      and me.created_at >= (select (value->>'once_from')::timestamptz from app_settings where key = 'launch_offer')
      and (o.owner_id = me.owner_id
        or offer_phone_key(o.contact_phone) in (offer_phone_key(me.contact_phone), offer_phone_key(mp.phone))
        or offer_phone_key(op.phone) in (offer_phone_key(me.contact_phone), offer_phone_key(mp.phone)))
      and case when p_paid then exists (select 1 from invoices i where i.shop_id = o.id and i.kind = 'plan' and i.egp > 0
                                          and (i.status = 'paid' or (i.status = 'pending' and i.submitted_at is not null)))
               else o.approval_trial_started end)
$$;

-- live version: 20261212000220_launch_offer_dates.sql
create or replace function begin_shop_approval_trial() returns trigger
language plpgsql security definer set search_path = public as $$
declare d record; week timestamptz := now() + make_interval(days => offer_trial_days()); ends timestamptz;
begin
  if new.is_verified and not new.approval_trial_started then
    if offer_used_elsewhere(new.id, false) then
      -- no second free period; days the admin added by hand stay
      update subscriptions set trial_started_at = now(), updated_at = now(),
        trial_ends_at = case when trial_ends_at > new.created_at + interval '7 days' then trial_ends_at else now() end
        where shop_id = new.id and status = 'trial';
    else
      select * into d from launch_offer_dates();
      -- registered while the launch offer ran: its terms hold even if the approval came later
      ends := case when new.created_at < d.launch_on then greatest(week, d.free_until) else week end;
      update subscriptions set trial_started_at = now(), updated_at = now(),
        trial_ends_at = greatest(coalesce(trial_ends_at, now()), case when plan = 'system' then week else ends end),
        trial_offer_ends_at = case when plan = 'system' then greatest(coalesce(trial_ends_at, now()), ends) end
        where shop_id = new.id and status = 'trial';
    end if;
    update shops set approval_trial_started = true where id = new.id;
  end if;
  return null;
end $$;

-- live version: 20261212000220_launch_offer_dates.sql
create or replace function launch_offer_apply() returns int
language plpgsql security definer set search_path = public as $$
declare d record; n int;
begin
  select * into d from launch_offer_dates();
  if d.free_until is null or d.launch_on is null or now() >= d.launch_on then return 0; end if;
  update subscriptions su set updated_at = now(),
      trial_ends_at = case when su.plan = 'system' then su.trial_ends_at else d.free_until end,
      trial_offer_ends_at = case when su.plan = 'system' then d.free_until end
    from shops s
    where s.id = su.shop_id and su.status = 'trial' and s.is_verified and s.approval_trial_started and s.deleted_at is null
      and coalesce(case when su.plan = 'system' then su.trial_offer_ends_at else su.trial_ends_at end, '-infinity') < d.free_until
      and not offer_used_elsewhere(s.id, false);
  get diagnostics n = row_count;
  return n;
end $$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql
create or replace function admin_set_launch_offer(p_free_until date, p_launch_on date) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_free_until is null or p_launch_on is null or p_free_until < date '2026-01-01' or p_free_until > date '2030-01-01'
     or p_launch_on < date '2026-01-01' or p_launch_on > date '2030-01-01' then
    raise exception 'راجع التواريخ.' using errcode = 'P0001';
  end if;
  insert into app_settings (key, value, updated_by, updated_at)
  values ('launch_offer', jsonb_build_object('free_until', p_free_until, 'launch_on', p_launch_on), auth.uid(), now())
  on conflict (key) do update set value = app_settings.value || excluded.value, updated_by = excluded.updated_by, updated_at = now();
  return launch_offer_apply();
end $$;

-- The free period starts once, in begin_shop_approval_trial: hiding a shop and approving it again adds nothing.
-- live version: 20261212000142_shop_review_reason.sql
create or replace function admin_set_verified(p_shop uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = public as $$
declare was boolean;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select is_verified into was from shops where id = p_shop for update;
  update shops set is_verified = p_verified, approval_blocked = not p_verified,
    approval_trial_started = approval_trial_started or coalesce(was, false),
    approval_status = case when p_verified then null else approval_status end,
    approval_reason = case when p_verified then null else approval_reason end,
    approval_note = case when p_verified then null else approval_note end
  where id = p_shop;
end $$;

-- System Only can be tried now, for its own 7 days; leaving it gives back the free period the shop had.
-- live version: 20261216052317_subscription_v2_trial_choice.sql
create or replace function shop_choose_tier(p_shop uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
declare pl plans; su subscriptions; cap timestamptz;
begin
  perform require_owner(p_shop);
  if subscription_v2.is_v2_shop(p_shop) then
    pl := subscription_v2.offer_plan(p_plan);   -- the selected offer, never the legacy row
  else
    select * into pl from plans where key = p_plan and active;
  end if;
  if pl.key is null then raise exception 'الفئة دي مش موجودة.' using errcode = 'P0001'; end if;
  select * into su from subscriptions where shop_id = p_shop and status = 'trial' for update;
  if su.shop_id is null then
    raise exception 'غيّر الفئة من «الاشتراك» عشان تدفع الفرق.' using errcode = 'P0001';
  end if;
  if pl.key = 'system' and su.plan = 'system' then
    null;   -- already on it: days the admin added stay
  elsif pl.key = 'system' then
    select least(su.trial_ends_at, coalesce(su.trial_started_at, s.created_at) + make_interval(days => offer_trial_days()))
      into cap from shops s where s.id = p_shop;
    if cap <= now() then
      raise exception '%', format('الأيام المجانية لباقة «%s» خلصت. اشترك فيها من «الاشتراك».', pl.name)
        using errcode = 'P0001', hint = 'plan_limit';
    end if;
    update subscriptions set plan = pl.key, updated_at = now(), trial_ends_at = cap,
      trial_offer_ends_at = coalesce(trial_offer_ends_at, trial_ends_at) where shop_id = p_shop;
  else
    update subscriptions set plan = pl.key, updated_at = now(),
      trial_ends_at = greatest(trial_ends_at, trial_offer_ends_at), trial_offer_ends_at = null where shop_id = p_shop;
  end if;
  update shops set auto_advance = (pl.mode = 'system'), auto_accept = case when pl.mode = 'simple' then false else auto_accept end
    where id = p_shop;
end $$;

-- live version: 20261219133138_admin_shop_set_plan_v2_offers.sql
create or replace function admin_shop_set_plan(p_shop uuid, p_plan text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare sh shops; su subscriptions; why text := nullif(btrim(p_reason), ''); staff_limit int; workers int;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if coalesce(length(why), 0) not between 3 and 180 then
    raise exception 'اكتب سبب الإجراء من ٣ لـ١٨٠ حرف.' using errcode = 'P0001';
  end if;
  select * into sh from shops where id = p_shop and deleted_at is null;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  if sh.main_shop_id is not null then
    raise exception 'الفرع بيمشي على باقة المحل الرئيسي. غيّر باقة المحل الرئيسي.' using errcode = 'P0001';
  end if;
  if (subscription_v2.is_v2_shop(p_shop) and not exists (select 1 from subscription_v2.offer_versions o where o.plan_key = p_plan))
     or (not subscription_v2.is_v2_shop(p_shop) and not exists (select 1 from plans where key = p_plan and active)) then
    raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001';
  end if;
  select * into su from subscriptions where shop_id = p_shop for update;
  if not found then raise exception 'المحل لسه ماعندوش اشتراك.' using errcode = 'P0001'; end if;
  if su.plan = p_plan then return; end if;
  if su.next_plan_invoice is not null then
    raise exception 'فيه تغيير باقة مدفوع مستني الفترة الجاية. استنى لما يبدأ أو رجّع الفلوس الأول.' using errcode = 'P0001';
  end if;
  staff_limit := (plan_for_shop(p_shop, p_plan)).max_staff;
  workers := plan_worker_count(p_shop);
  if staff_limit is not null and workers > staff_limit then
    raise exception 'عدد العمال الحالي (%) أكتر من حد الباقة الجديدة (%).', workers, staff_limit
      using errcode = 'P0001', hint = 'plan_limit';
  end if;
  update subscriptions set plan = p_plan, updated_at = now(),
    trial_ends_at = case when p_plan <> 'system' and status = 'trial' then greatest(trial_ends_at, trial_offer_ends_at) else trial_ends_at end,
    trial_offer_ends_at = case when p_plan = 'system' then trial_offer_ends_at end where shop_id = p_shop;
  insert into shop_plan_admin_changes (shop_id, actor, kind, from_plan, to_plan, reason)
  values (p_shop, auth.uid(), 'plan', su.plan, p_plan, why);
end $$;

-- Paying another plan while trying System Only starts after the free period the shop had, not after the 7 days.
-- live version: 20261215213815_subscription_v2_addon_orders.sql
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
              when cur.status = 'trial' and inv.plan <> 'system' and cur.trial_offer_ends_at > now() then greatest(cur.trial_offer_ends_at, cur.trial_ends_at)
              when st = 'trial' and cur.trial_ends_at is not null then greatest(now(), cur.trial_ends_at)
              else now() end;
  update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
                      period_start = frm, period_end = add_period(frm, inv.cycle)
    where id = inv.id
    returning * into inv;
  insert into subscriptions (shop_id, plan, cycle, status, period_end, auto_renew, renew_approved_at, updated_at)
  values (inv.shop_id, inv.plan, inv.cycle, 'active', add_period(frm, inv.cycle), inv.auto_renew, case when inv.auto_renew then now() end, now())
  on conflict (shop_id) do update set plan = excluded.plan, cycle = excluded.cycle, status = 'active', trial_ends_at = null, trial_offer_ends_at = null,
    period_end = excluded.period_end, auto_renew = excluded.auto_renew, renew_approved_at = excluded.renew_approved_at, updated_at = now();
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', manual_pay_text(inv.provider, 'msg_confirmed', 'باقتك اتفعلت.'));
  perform shop_invite_reward(inv);
  perform shop_rewards_apply(inv.shop_id);
end $$;

-- The first-month discount is once per owner; a quote without it no longer shows its price.
-- live version: 20261216041724_subscription_v2_per_shop_routing.sql
create or replace function plan_quote_for(p_shop uuid, p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q jsonb := subscription_v2.shop_plan_quote(p_shop, p_plan, p_cycle); first_ boolean; deal int; price int;
begin
  first_ := p_cycle = 'month' and not exists (select 1 from invoices where shop_id = p_shop and status = 'paid')
    and not offer_used_elsewhere(p_shop, true);
  if first_ and (q->>'intro_pct')::int > 0 then
    q := q || jsonb_build_object('usd', ceil((q->>'intro_usd')::numeric)::int, 'egp', (q->>'intro_egp')::int,
                                 'discount_pct', (q->>'intro_pct')::int, 'first_month', true);
  else
    q := q || jsonb_build_object('first_month', false, 'intro_pct', 0, 'intro_usd', null, 'intro_egp', null);
  end if;
  if p_cycle = 'month' and p_plan <> 'system' then   -- System Only takes no discount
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

-- live version: 20261217205858_checkout_server_quote.sql
create or replace function subscription_v2.checkout_amount(p_shop uuid, p_plan text, p_cycle text, p_coupon text, q jsonb, p_lock boolean,
  out egp int, out usd int, out deal int, out code text, out pct int, out amount int, out months int, out refs int)
language plpgsql set search_path = public, pg_temp as $$
declare c coupons; base int; base_usd int; total int;
begin
  pct := 0; amount := 0; months := 0; refs := 0;
  base := coalesce(q->>'base_egp', q->>'egp')::int;   -- without the shop's own discount
  base_usd := coalesce(q->>'base_usd', q->>'usd')::int;
  if nullif(coupon_norm(p_coupon), '') is not null then
    c := coupon_for(p_coupon, p_shop, p_plan, p_cycle, p_lock);
    code := c.code; pct := coalesce(c.pct, 0); amount := coalesce(c.amount_egp, 0); months := coalesce(c.free_months, 0);
  end if;
  if months > 0 then
    egp := 0; usd := 0;   -- a free period: nothing to pay
  else
    if p_cycle = 'month' and base > 0 and p_plan <> 'system' then
      -- only as many 10 % steps as still lower the price after the code
      refs := least(referral_available(p_shop), 10,
                    greatest(0, ceil((base * (100 - pct) / 100.0 - amount) * 10 / base)::int));
    end if;
    total := least(100, pct + refs * 10);
    egp := greatest(0, round(base * (100 - total) / 100.0)::int - amount);
    usd := case when amount = 0 then round(base_usd * (100 - total) / 100.0)
                when base = 0 then 0
                else round(base_usd * egp / base::numeric) end;
    -- the shop's own discount never adds to a code or a referral credit: the lower price counts, the other stays unused
    if q ? 'shop_pct' and (q->>'egp')::int < egp then
      deal := (q->>'shop_pct')::int; egp := (q->>'egp')::int; usd := (q->>'usd')::int;
      code := null; pct := 0; amount := 0; refs := 0;
    end if;
  end if;
end $$;

-- live version: 20261212000339_coupon_targeting.sql
create or replace function coupon_for(p_code text, p_shop uuid, p_plan text default null, p_cycle text default null,
                                      p_lock boolean default false) returns coupons
language plpgsql volatile security definer set search_path = public as $$
declare c coupons; by_shop uuid; campaign_active boolean;
begin
  if p_lock then
    select * into c from coupons where code = coupon_norm(p_code) for update;
  else
    select * into c from coupons where code = coupon_norm(p_code);
  end if;
  if c.code is null or not c.active or c.expires_at < now() then
    raise exception 'الكوبون ده مش صحيح أو خلص.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if c.starts_at is not null and c.starts_at > now() then
    raise exception 'الكوبون ده لسه ما بدأش.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if c.shops is not null and not (p_shop = any (c.shops)) then
    raise exception 'الكوبون ده مش لمحلك.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if c.new_only and exists (select 1 from invoices i where i.shop_id = p_shop and i.status = 'paid' and i.egp > 0) then
    raise exception 'الكوبون ده للمشتركين الجداد بس.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if c.campaign_id is not null then
    if p_lock then
      select active into campaign_active from coupon_campaigns where id = c.campaign_id for share;
    else
      select active into campaign_active from coupon_campaigns where id = c.campaign_id;
    end if;
    if not coalesce(campaign_active, false) then
      raise exception 'الكوبون ده مش صحيح أو خلص.' using errcode = 'P0001', hint = 'coupon_invalid';
    end if;
  end if;
  select shop_id into by_shop from invoices where coupon = c.code and status in ('pending', 'paid')
    order by (shop_id = p_shop) desc limit 1;
  if by_shop = p_shop then
    raise exception 'محلك استخدم الكوبون ده قبل كده.' using errcode = 'P0001', hint = 'coupon_invalid';
  elsif by_shop is not null then
    raise exception 'الكوبون ده اتستخدم قبل كده.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if p_plan = 'system' then
    raise exception 'باقة سيستم فقط مالهاش كوبونات أو خصومات.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if p_plan is not null and c.plans is not null and not (p_plan = any (c.plans)) then
    raise exception 'الكوبون ده مش للباقة دي.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if p_cycle is not null and c.cycles is not null and not (p_cycle = any (c.cycles)) then
    raise exception '%', case when c.cycles = array['month'] then 'الكوبون ده للاشتراك الشهري بس.' else 'الكوبون ده للاشتراك السنوي بس.' end
      using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  return c;
end $$;

-- Two shops of one owner can both hold an unpaid order at the discount: only the first one sent keeps it.
create function invoices_first_month_once() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.submitted_at is not null and old.submitted_at is null and new.kind = 'plan' and new.cycle = 'month'
     and new.plan_change is null and new.shop_pct is null and new.discount_pct > 0 then
    perform pg_advisory_xact_lock(hashtext('first-month'), hashtext((select owner_id::text from shops where id = new.shop_id)));
    if offer_used_elsewhere(new.shop_id, true) then
      raise exception 'خصم أول شهر بيتاخد مرة واحدة، واتستخدم مع محل تاني ليك. الغي الطلب واعمله تاني بالسعر الحالي، أو كلّم الدعم لو حوّلت.'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger invoices_first_month_once before update of submitted_at on invoices
  for each row execute function invoices_first_month_once();

-- Each plan carries the free period a new shop gets on it now; null for an owner who already used it.
-- live version: 20261216061011_subscription_v2_offer_visibility.sql
create or replace function plans_public(p_shop uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare owner_ boolean := p_shop is not null and is_shop_owner(p_shop);
  enrolled boolean := owner_ and subscription_v2.is_v2_shop(p_shop);
  launched boolean := (select g.enroll_new_shops from subscription_v2.release_gate g where g.singleton);
  used_ boolean := owner_ and offer_used_elsewhere(p_shop, false);
  sys_over_ boolean := owner_ and exists (select 1 from shops s join subscriptions su on su.shop_id = s.id where s.id = p_shop and (su.status <> 'trial'
    or coalesce(su.trial_started_at, s.created_at) + make_interval(days => offer_trial_days()) <= now()));
begin
  if enrolled or (not owner_ and coalesce(launched, false)) then
    return (
      select coalesce(jsonb_agg(jsonb_build_object('key', o.plan_key, 'name', s->>'name', 'name_en', s->>'name_en', 'icon', s->>'icon',
               'tier', (s->>'tier')::int, 'mode', s->>'mode', 'monthly_tickets', (s->>'monthly_tickets')::int,
               'max_staff', (s->>'max_staff')::int, 'max_chairs', (s->>'max_chairs')::int,
               'public_listing', (s->>'public_listing')::boolean, 'public_offer', (s->>'public_offer')::boolean,
               'referral_rewards', (s->>'referral_rewards')::boolean,
               'features', s->'features', 'color', s->>'color', 'description', s->>'description',
               -- a selected offer is public unless its active legacy key is hidden by the admin
               'signup_hidden', coalesce(lp.active and lp.signup_hidden, false),
               'trial', case when not used_ and not (o.plan_key = 'system' and sys_over_) then offer_trial(o.plan_key <> 'system') end,
               'month', case when enrolled then plan_quote_for(p_shop, o.plan_key, 'month')
                             else subscription_v2.quote_version(o.plan_key, o.revision, 'month', now()) end,
               'year', case when enrolled then plan_quote_for(p_shop, o.plan_key, 'year')
                            else subscription_v2.quote_version(o.plan_key, o.revision, 'year', now()) end)
             order by (s->>'sort')::int, o.plan_key), '[]'::jsonb)
      from subscription_v2.offer_versions o
      join subscription_v2.plan_versions v on v.plan_key = o.plan_key and v.revision = o.revision
      cross join lateral (select v.snapshot as s) x
      left join plans lp on lp.key = o.plan_key);
  end if;
  return (
  select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'name_en', p.name_en, 'icon', p.icon,
           'tier', p.tier, 'mode', p.mode, 'monthly_tickets', p.monthly_tickets,
           'max_staff', p.max_staff, 'max_chairs', p.max_chairs,
           'public_listing', p.public_listing, 'public_offer', p.public_offer, 'referral_rewards', p.referral_rewards,
           'features', to_jsonb(p.features), 'color', p.color,
           'description', p.description, 'signup_hidden', p.signup_hidden,
           'trial', case when not used_ and not (p.key = 'system' and sys_over_) then offer_trial(p.key <> 'system') end,
           'month', case when p_shop is not null and is_shop_owner(p_shop) then plan_quote_for(p_shop, p.key, 'month') else plan_quote(p.key, 'month') end,
           'year', plan_quote(p.key, 'year')) order by p.sort), '[]'::jsonb)
  from plans p where p.active);
end $$;

-- A 7-day trial that has just started does not get the «7 days left» notice.
-- live version: 20261217212649_grace_reminders.sql
create or replace function plan_end_reminders_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; stage int; n int := 0;
begin
  for r in
    select s.shop_id, sh.owner_id,
           case when s.status = 'trial' then s.trial_ends_at else s.period_end end as ends_at,
           s.status, s.trial_started_at
    from subscriptions s join shops sh on sh.id = s.shop_id
    where sh.deleted_at is null
      and ((s.status = 'trial' and s.trial_ends_at between now() and now() + interval '7 days')
        or (s.status = 'active' and s.period_end between now() and now() + interval '7 days'))
      and not exists (select 1 from invoices i where i.shop_id = s.shop_id and i.status = 'pending' and i.submitted_at is not null)
  loop
    stage := case when r.ends_at <= now() + interval '1 day' then 1 when r.ends_at <= now() + interval '3 days' then 3 else 7 end;
    if stage = 7 and r.status = 'trial' and r.trial_started_at > now() - interval '1 day' then continue; end if;
    if exists (select 1 from subscription_reminders where shop_id = r.shop_id and ends_at = r.ends_at and days <= stage) then continue; end if;
    insert into subscription_reminders (shop_id, ends_at, days)
      select r.shop_id, r.ends_at, d from unnest(array[7, 3, 1]) d where d >= stage
      on conflict do nothing;
    perform notify_user(r.owner_id, r.shop_id, 'warn',
      case when r.status = 'trial' then 'الفترة المجانية قربت تخلص' else 'الاشتراك قرب يخلص' end,
      case stage when 1 then 'فاضل يوم واحد. جدّد من «الاشتراك» عشان المحل يفضل ظاهر للزباين.'
                 when 3 then 'فاضل ٣ أيام. جدّد من «الاشتراك» عشان المحل يفضل ظاهر للزباين.'
                 else 'فاضل ٧ أيام. تقدر تجدّد من دلوقتي من «الاشتراك».' end);
    n := n + 1;
  end loop;

  -- grace: the paid period ended, the shop is still listed until period_end + 7 days
  for r in
    select s.shop_id, sh.owner_id, s.period_end + interval '7 days' as locks_at
    from subscriptions s join shops sh on sh.id = s.shop_id
    where sh.deleted_at is null and s.status = 'active'
      and s.period_end < now() and s.period_end + interval '7 days' > now()
      and not exists (select 1 from invoices i where i.shop_id = s.shop_id and i.status = 'pending' and i.submitted_at is not null)
  loop
    stage := case when r.locks_at <= now() + interval '1 day' then 1 else 7 end;
    if exists (select 1 from subscription_reminders where shop_id = r.shop_id and ends_at = r.locks_at and days <= stage) then continue; end if;
    insert into subscription_reminders (shop_id, ends_at, days)
      select r.shop_id, r.locks_at, d from unnest(array[7, 1]) d where d >= stage
      on conflict do nothing;
    perform notify_user(r.owner_id, r.shop_id, 'warn',
      case stage when 1 then 'المحل هيختفي بكرة' else 'الاشتراك خلص' end,
      case stage when 1 then 'آخر يوم سماح. ابعت الدفع من «الاشتراك» عشان المحل يفضل ظاهر ويستقبل حجوزات.'
                 else 'المحل لسه ظاهر ٧ أيام سماح. ابعت الدفع من «الاشتراك» قبل ما المحل يختفي من البحث.' end);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function offer_trial_days(), offer_trial(boolean), offer_phone_key(text), offer_used_elsewhere(uuid, boolean),
  invoices_first_month_once() from public, anon, authenticated;
