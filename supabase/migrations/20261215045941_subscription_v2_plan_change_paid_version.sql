-- Subscription V2 (02b-2b-2b-2, part: upgrades, downgrade settlement, branches).
-- Gate stays OFF. While it is OFF, every result below is the same as before.

-- live version: 20261214202056. An upgrade keeps the paid period's end, so it
-- must also keep its monthly counter: the anniversary comes from the last paid
-- period that is not an upgrade. Otherwise each upgrade gave a fresh month.
create or replace function subscription_v2.quota_anchor(p_shop uuid,p_at timestamptz)
returns timestamptz language sql stable security invoker set search_path=pg_catalog as $$
  select coalesce(
    (select x.valid_from from subscription_v2.paid_periods x
       join public.invoices i on i.id=x.invoice_id and i.status='paid' and i.plan_change is distinct from 'upgrade'
      where x.shop_id=m.id and x.valid_from<=p_at
      order by x.valid_from desc,x.settled_at desc,x.invoice_id desc limit 1),
    (select coalesce(s.period_end,s.trial_ends_at) from public.subscriptions s where s.shop_id=m.id),
    m.created_at)
  from public.shops b join public.shops m on m.id=coalesce(b.main_shop_id,b.id)
  where b.id=p_shop
$$;

-- live version: 20261215003700. A branch stays allowed by the main shop's paid
-- version, not by today's catalog.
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

-- live version: 20261212000308. At settlement the staff cap is the one in the
-- order being paid (p_invoice), not one edited in the catalog after the order.
drop function require_downgrade_staff_limit(uuid, text);
create function require_downgrade_staff_limit(p_shop uuid, p_plan text, p_invoice uuid default null) returns void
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
  if p_invoice is not null and exists (select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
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
revoke all on function require_downgrade_staff_limit(uuid, text, uuid) from public, anon, authenticated;

-- live version: 20261212000328. Only the staff check changes (passes the order).
create or replace function settle_invoice(p_invoice uuid, p_ok boolean, p_provider_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices; st text; cur subscriptions; frm timestamptz; until_ timestamptz; extra int;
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
