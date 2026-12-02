-- Phase 12 (R19.9): charge the remaining difference for upgrades and schedule prepaid downgrades.
alter table invoices add column plan_change text check (plan_change in ('upgrade', 'downgrade')),
  add column change_from_plan text references plans (key), add column change_from_end timestamptz;
alter table subscriptions add column next_plan_invoice uuid references invoices (id) on delete set null;

create function plan_worker_count(p_shop uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from chairs c left join acc_staff a on a.chair_id = c.id
  where c.shop_id = p_shop
    and (a.status in ('active', 'leave') or (a.chair_id is null and c.profile_id is not null))
$$;

create function effective_subscription(p_shop uuid, p_at timestamptz) returns subscriptions
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; i invoices; target_limit int;
begin
  select * into s from subscriptions where shop_id = p_shop;
  if s.status = 'active' and s.next_plan_invoice is not null then
    select * into i from invoices where id = s.next_plan_invoice and shop_id = p_shop
      and status = 'paid' and period_start <= p_at;
    if found then
      select max_staff into target_limit from plans where key = i.plan;
      if target_limit is not null and plan_worker_count(p_shop) > target_limit then return s; end if;
      s.plan := i.plan;
      s.cycle := i.cycle;
      s.period_end := i.period_end;
      s.next_plan_invoice := null;
    end if;
  end if;
  return s;
end $$;

-- The effective period is visible as soon as it starts. Persist it before new orders and during billing.
create function apply_scheduled_plan(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare current_sub subscriptions; effective_sub subscriptions;
begin
  perform 1 from shops where id = p_shop and deleted_at is null for update;
  if not found then return; end if;
  select * into current_sub from subscriptions where shop_id = p_shop for update;
  if current_sub.next_plan_invoice is null then return; end if;
  effective_sub := effective_subscription(p_shop, now());
  if effective_sub.next_plan_invoice is not null then return; end if;
  update subscriptions set plan = effective_sub.plan, cycle = effective_sub.cycle,
    period_end = effective_sub.period_end, next_plan_invoice = null, updated_at = now()
    where shop_id = p_shop;
  perform shop_rewards_apply(p_shop);
end $$;

create function check_scheduled_staff() returns trigger
language plpgsql security definer set search_path = public as $$
declare target_limit int;
begin
  select p.max_staff into target_limit from subscriptions s
    join invoices i on i.id = s.next_plan_invoice join plans p on p.key = i.plan
    where s.shop_id = new.shop_id and s.status = 'active';
  if target_limit is not null and plan_worker_count(new.shop_id) > target_limit then
    raise exception 'عدد العمال أكتر من حد الباقة اللي دفعت لها مقدّمًا.' using errcode = 'P0001', hint = 'plan_limit';
  end if;
  return new;
end $$;

create trigger chairs_scheduled_staff_limit after insert or update of profile_id on chairs
  for each row when (new.profile_id is not null) execute function check_scheduled_staff();
create trigger acc_staff_scheduled_staff_limit after insert or update of status on acc_staff
  for each row when (new.status in ('active', 'leave')) execute function check_scheduled_staff();

create function plan_change_quote(p_shop uuid, p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; q jsonb; target_rank int; current_rank int;
  paid_from timestamptz; cycle_length numeric; remaining numeric; difference int;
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
  difference := ceil(greatest(0, (q->>'egp_full')::int - ((plan_quote(s.plan, s.cycle))->>'egp_full')::int)
    * remaining / cycle_length);
  return q || jsonb_build_object('kind', 'upgrade', 'effective_at', now(), 'period_end', s.period_end,
                                 'egp', difference, 'usd', round(difference / (q->>'egp_per_usd')::numeric),
                                 'discount_pct', 0, 'first_month', false);
end $$;

revoke all on function plan_worker_count(uuid), effective_subscription(uuid,timestamptz),
  apply_scheduled_plan(uuid), check_scheduled_staff(), plan_change_quote(uuid,text,text)
  from public, anon, authenticated;
grant execute on function plan_change_quote(uuid,text,text) to authenticated;

create or replace function shop_rewards_apply(p_shop uuid) returns int
language plpgsql security definer set search_path = public as $$
declare st text; m int;
begin
  perform 1 from subscriptions where shop_id = p_shop for update;
  if exists (select 1 from subscriptions where shop_id = p_shop and next_plan_invoice is not null) then return 0; end if;
  if not (shop_plan(p_shop)).referral_rewards then
    update shop_rewards set status = 'refused', note = left(note || ' · باقة سيستم مالهاش مكافآت', 120)
      where shop_id = p_shop and status = 'pending';
    return 0;
  end if;
  st := sub_state(p_shop);
  if st not in ('trial', 'active', 'grace') then return 0; end if;   -- waits for the next paid plan
  select coalesce(sum(months), 0) into m from shop_rewards where shop_id = p_shop and status = 'pending';
  if m = 0 then return 0; end if;
  if st = 'trial' then
    update subscriptions set trial_ends_at = greatest(trial_ends_at, now()) + make_interval(months => m), updated_at = now()
      where shop_id = p_shop;
  else
    update subscriptions set period_end = greatest(period_end, now()) + make_interval(months => m), updated_at = now()
      where shop_id = p_shop;
  end if;
  update shop_rewards set status = 'applied', applied_at = now() where shop_id = p_shop and status = 'pending';
  perform notify_user((select owner_id from shops where id = p_shop), p_shop, 'ok', 'كسبت ' || months_label(m) || ' ببلاش',
    format('اتضافلك %s ببلاش على باقتك من المكافآت.', months_label(m)));
  return m;
end $$;

create or replace function sub_state(p_shop uuid, p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public as $$
  select case
    when s.shop_id is null then 'none'
    when s.status = 'trial' and p_now < s.trial_ends_at then 'trial'
    when s.status = 'active' and p_now < s.period_end then 'active'
    when s.status = 'active' and p_now < s.period_end + interval '7 days' then 'grace'
    when s.temp_until is not null and p_now < s.temp_until then 'grace'
    else 'ended'
  end
  from (select 1) one cross join lateral effective_subscription(p_shop, p_now) s
$$;

create or replace function ticket_limit(p_shop uuid, p_now timestamptz default now()) returns int
language sql stable security definer set search_path = public as $$
  select case when sub_state(p_shop, p_now) in ('none', 'ended') then 0
              else (select p.monthly_tickets from effective_subscription(p_shop, p_now) s join plans p on p.key = s.plan) end
$$;

create or replace function shop_plan(p_shop uuid) returns plans
language sql stable security definer set search_path = public as $$
  select coalesce((select p from effective_subscription(p_shop, now()) s join plans p on p.key = s.plan),
                  (select p from plans p where p.key = 'start'))
$$;

create or replace function shop_tier(p_shop uuid) returns int
language sql stable security definer set search_path = public as $$
  select (shop_plan(p_shop)).tier
$$;

create or replace function shop_mode(p_shop uuid) returns text
language sql stable security definer set search_path = public as $$
  select (shop_plan(p_shop)).mode
$$;

create or replace function my_shops() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_verified', s.is_verified,
                                               'is_open', s.is_open, 'owner', s.owner_id = auth.uid(), 'state', sub_state(s.id),
                                               'plan', su.plan, 'tier', pl.tier, 'mode', pl.mode, 'plan_name', pl.name,
                                               'limit', pl.monthly_tickets, 'auto_accept', (s.auto_accept and 'auto_accept' = any(pl.features)),
                                               'home_service', s.home_service, 'home_radius_km', s.home_radius_km,
                                               'used', coalesce((select tickets from shop_usage where shop_id = s.id and month = month_key(now())), 0))
                            order by s.created_at), '[]'::jsonb)
  from shops s
  cross join lateral effective_subscription(s.id, now()) su
  left join plans pl on pl.key = su.plan
  where s.owner_id = auth.uid() or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = auth.uid())
$$;

create or replace function shop_home_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; su subscriptions; st text; ends timestamptz; why text[] := '{}'; owner_ boolean; pr shop_home_prefs;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  owner_ := is_shop_owner(p_shop) or is_admin();
  st := sub_state(p_shop);
  if s.deleted_at is not null then why := why || 'deleted'::text; end if;
  if not s.is_verified then why := why || coalesce(shop_approval_issue(s), 'review'); end if;
  if st not in ('trial', 'active', 'grace') then why := why || 'subscription'::text; end if;
  if not shop_listed(p_shop) then why := why || 'plan'::text; end if;
  su := effective_subscription(p_shop, now());
  select * into pr from shop_home_prefs where shop_id = p_shop and profile_id = auth.uid();
  ends := case st when 'trial' then su.trial_ends_at when 'active' then su.period_end
                  when 'grace' then case when su.status = 'active' and now() < su.period_end + interval '7 days'
                                         then su.period_end + interval '7 days' else su.temp_until end end;
  return jsonb_build_object(
    'visible', cardinality(why) = 0,
    'hidden_reasons', to_jsonb(why),
    'sub', case when owner_ then jsonb_build_object('state', st, 'ends_at', ends, 'auto_renew', coalesce(su.auto_renew, false),
             'days_left', case when ends is not null then greatest(0, ceil(extract(epoch from ends - now()) / 86400))::int end) end,
    'hide', to_jsonb(coalesce(pr.hide, '{}'::text[])),
    'order', to_jsonb(coalesce(pr.card_order, '{}'::text[])));
end $$;

create or replace function plan_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions;
begin
  perform require_owner(p_shop);
  s := effective_subscription(p_shop, now());
  return jsonb_build_object(
    'state', sub_state(p_shop),
    'sub', case when s.shop_id is not null then jsonb_build_object('plan', s.plan, 'cycle', s.cycle,
      'status', s.status, 'trial_ends_at', s.trial_ends_at, 'period_end', s.period_end) end,
    'scheduled', (select jsonb_build_object('plan', i.plan, 'cycle', i.cycle, 'effective_at', i.period_start)
      from invoices i where i.id = s.next_plan_invoice),
    'pending', (select to_jsonb(i) || jsonb_build_object('plan_name', p.name) from invoices i join plans p on p.key = i.plan
                where i.shop_id = p_shop and i.status = 'pending' order by i.created_at desc limit 1),
    'last', (select jsonb_agg(x order by x->>'created_at' desc) from (
               select to_jsonb(i) || jsonb_build_object('plan_name', p.name) as x from invoices i join plans p on p.key = i.plan
               where i.shop_id = p_shop and i.status in ('paid', 'failed') order by i.created_at desc limit 5) y),
    'targets', pay_targets());
end $$;

create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets(); c coupons; code text; pct int := 0; amount int := 0; months int := 0;
        egp int; usd int; base int; method text := p_method; refs int := 0; total int; previous subscriptions;
begin
  perform require_owner(p_shop);
  perform 1 from shops where id = p_shop for update;
  perform apply_scheduled_plan(p_shop);
  select * into previous from subscriptions where shop_id = p_shop;
  if previous.next_plan_invoice is not null then
    raise exception 'فيه تخفيض مدفوع مقدّمًا للمحل ده.' using errcode = 'P0001';
  end if;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  q := plan_change_quote(p_shop, p_plan, p_cycle);
  if q->>'requires_cycle' is not null then
    raise exception 'اختار نفس مدة اشتراكك الحالي عشان ترقي الباقة.' using errcode = 'P0001';
  end if;
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  base := (q->>'egp')::int;
  perform require_downgrade_staff_limit(p_shop, p_plan);
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';   -- frees what an old order held
  if nullif(coupon_norm(p_coupon), '') is not null then
    c := coupon_for(p_coupon, p_shop, p_plan, p_cycle, true);
    code := c.code; pct := coalesce(c.pct, 0); amount := coalesce(c.amount_egp, 0); months := coalesce(c.free_months, 0);
  end if;
  if months > 0 then
    egp := 0; usd := 0;   -- a free period: nothing to pay
  else
    if p_cycle = 'month' and base > 0 then
      -- only as many 10 % steps as still lower the price after the code
      refs := least(referral_available(p_shop), 10,
                    greatest(0, ceil((base * (100 - pct) / 100.0 - amount) * 10 / base)::int));
    end if;
    total := least(100, pct + refs * 10);
    egp := greatest(0, round(base * (100 - total) / 100.0)::int - amount);
    usd := case when amount = 0 then round((q->>'usd')::int * (100 - total) / 100.0)
                when base = 0 then 0
                else round((q->>'usd')::int * egp / base::numeric) end;
  end if;
  if egp = 0 then
    method := 'coupon';   -- nothing to pay
  else
    if p_method not in ('vodafone_cash', 'instapay') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
    if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
      raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
    end if;
  end if;
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key,
                        coupon, coupon_pct, coupon_amount, free_months, ref_credits,
                        plan_change, change_from_plan, change_from_end)
  values (p_shop, p_plan, p_cycle, usd, (q->>'usd_full')::int, (q->>'discount_pct')::int, (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, egp, method, 'manual-' || gen_random_uuid(), code, nullif(pct, 0), nullif(amount, 0),
          nullif(months, 0), refs, q->>'kind',
          case when q ? 'kind' then previous.plan end, case when q ? 'kind' then previous.period_end end)
  returning * into inv;
  if egp = 0 then
    perform settle_invoice(inv.id, true, 'free ' || coalesce(code, 'referrals'));   -- the plan starts now
    if months > 1 and inv.plan_change is null then   -- settle_invoice gave one month (the code's cycle is monthly); add the rest
      update invoices set period_end = period_end + make_interval(months => months - 1) where id = inv.id;
      update subscriptions set period_end = period_end + make_interval(months => months - 1), updated_at = now() where shop_id = p_shop;
    end if;
    select * into inv from invoices where id = inv.id;
  end if;
  return to_jsonb(inv) || jsonb_build_object('plan_name', q->>'name', 'targets', t, 'free', egp = 0, 'ref_pct', refs * 10);
end $$;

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
  st := sub_state(inv.shop_id);
  select * into cur from subscriptions where shop_id = inv.shop_id for update;
  perform require_downgrade_staff_limit(inv.shop_id, inv.plan);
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
      perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', 'باقتك اتفعلت.');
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
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', 'باقتك اتفعلت.');
  perform shop_invite_reward(inv);
  perform shop_rewards_apply(inv.shop_id);
end $$;

create or replace function admin_confirm_payment(p_invoice uuid, p_ok boolean, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices; sid uuid;
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select shop_id into sid from invoices where id = p_invoice;
  perform 1 from shops where id = sid for update;
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null or inv.status <> 'pending' then raise exception 'الدفعة دي اتراجعت قبل كده.' using errcode = 'P0001'; end if;
  if inv.submitted_at is null or inv.provider not in ('vodafone_cash','instapay') then
    raise exception 'الحلاق لسه ما بعتش التحويل للمراجعة.' using errcode = 'P0001';
  end if;
  if p_ok then
    perform settle_invoice(inv.id, true, 'manual:' || inv.id);
  else
    update invoices set reject_reason = nullif(left(trim(coalesce(p_reason, '')), 200), '') where id = inv.id;
    update invoices set status = 'failed', settled_at = now() where id = inv.id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'warn', 'الدفعة ما اتأكدتش',
      coalesce(nullif(trim(p_reason), ''), 'الفلوس ما وصلتش. راجع التحويل وابعت تاني، أو كلّم الدعم.'));
  end if;
end $$;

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
  return n;
end $$;
