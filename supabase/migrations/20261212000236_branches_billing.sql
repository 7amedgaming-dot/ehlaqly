-- phase 12 part 7: branches on Business, billed and synced to the main shop's period (R20.1, R5.7)
--
-- A branch is a shop with shops.main_shop_id set to its main shop, owned by the same owner. Only a Business
--   plan (feature 'branches') can add one; the main shop is the one branch the plan price includes.
-- The branch follows the main shop's subscription (effective_subscription): its plan, its free period and its
--   paid period. In a paid period each extra branch must also be paid: shops.branch_paid_until. A branch with
--   nothing paid for the current period is locked like an ended plan (7 days of grace after a paid branch period).
--   If the main shop leaves Business, its branches are locked until it comes back.
-- Price: plans.branch_usd (Business: 20 USD = 1,000 EGP a month at the fixed 50; a year = 10 months). Never in code.
-- Billing: branch_fees_quote / branch_fees_order make one invoice (invoices.kind = 'branches') for every branch
--   not yet paid up to the main shop's period end, each prorated by the days left; it is paid by the same
--   transfer flow (submit_subscription_transfer, admin_confirm_payment). settle_invoice gives each branch in it
--   branch_paid_until = the main period end it was quoted for.
-- A branch goes through the same automatic shop check as any new shop (name, place, phone).

alter table shops add column if not exists main_shop_id uuid references shops (id) on delete restrict;
alter table shops add column if not exists branch_paid_until timestamptz;
alter table shops add constraint shops_branch_not_self check (main_shop_id is null or main_shop_id <> id);
create index if not exists shops_main_shop on shops (main_shop_id) where main_shop_id is not null;

alter table plans add column if not exists branch_usd int check (branch_usd is null or branch_usd > 0);
update plans set branch_usd = 20 where key = 'chain' and branch_usd is null;

alter table invoices add column if not exists kind text not null default 'plan' check (kind in ('plan', 'branches'));
alter table invoices add column if not exists branch_ids uuid[];

-- The subscription a shop runs on ---------------------------------------------------------------------
-- live version: 20261212000233_prorated_plan_changes.sql; a branch now runs on its main shop's subscription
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
    if not exists (select 1 from plans where key = s.plan and 'branches' = any (features)) then
      s.status := 'paused';   -- the main shop left Business: sub_state gives 'ended'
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

-- Adding a branch ---------------------------------------------------------------------------------------
/** The owner of a Business main shop opens a branch: a new shop at the main shop's place (moved after on the map),
    with the main shop's services, prices and hours. */
create or replace function branch_create(p_main uuid, p_name text, p_area text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare m shops; sid uuid; nm text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); owner_name text;
begin
  perform require_user();
  select * into m from shops where id = p_main for update;
  if m.id is null or m.deleted_at is not null then raise exception 'المحل ده مش موجود.' using errcode = 'P0001'; end if;
  if m.owner_id is distinct from auth.uid() then raise exception 'صاحب المحل بس اللي يفتح فرع.' using errcode = 'P0001'; end if;
  if m.main_shop_id is not null then raise exception 'افتح الفرع من المحل الرئيسي.' using errcode = 'P0001'; end if;
  perform require_feature(p_main, 'branches');
  if length(nm) not between 2 and 80 then raise exception 'اكتب اسم الفرع من ٢ لـ ٨٠ حرف.' using errcode = 'P0001'; end if;
  if (select count(*) from shops where main_shop_id = p_main and deleted_at is null) >= 50 then
    raise exception 'أقصى عدد 50 فرع.' using errcode = 'P0001', hint = 'plan_limit';
  end if;
  select coalesce(nullif(trim(full_name), ''), nm) into owner_name from profiles where id = m.owner_id;
  sid := register_owner(owner_name, '', nm, left(trim(coalesce(nullif(p_area, ''), m.area)), 200),
                        m.lat, m.lng, m.hours, array[owner_name], '{}'::jsonb);
  update shops set main_shop_id = p_main, contact_phone = m.contact_phone, explicit_services = m.explicit_services where id = sid;
  insert into shop_services (shop_id, key, price, description, photo_url, active, duration_min, display_name)
    select sid, ss.key, ss.price, ss.description, ss.photo_url, ss.active, ss.duration_min, ss.display_name
    from shop_services ss join service_catalog c on c.key = ss.key and c.shop_id is null
    where ss.shop_id = p_main
  on conflict (shop_id, key) do nothing;
  insert into shop_hours (shop_id, dow, opens, closes, closed)
    select sid, dow, opens, closes, closed from shop_hours where shop_id = p_main
  on conflict (shop_id, dow) do nothing;
  return sid;
end $$;

-- A branch has no plan of its own: plan orders are refused on it
create or replace function invoices_branch_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'plan' and exists (select 1 from shops where id = new.shop_id and main_shop_id is not null) then
    raise exception 'الفرع ماشي على اشتراك المحل الرئيسي. اشترك من المحل الرئيسي.' using errcode = 'P0001', hint = 'branch_plan';
  end if;
  return new;
end $$;
drop trigger if exists invoices_branch_guard on invoices;
create trigger invoices_branch_guard before insert on invoices for each row execute function invoices_branch_guard();

-- Branch fees -------------------------------------------------------------------------------------------
/** Internal: each branch of p_main not yet paid up to the main shop's paid period end, and its prorated price. */
create or replace function branch_fee_lines(p_main uuid)
returns table (branch_id uuid, name text, paid_until timestamptz, from_at timestamptz, egp int)
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; full_ int; cycle_len numeric;
begin
  s := effective_subscription(p_main, now());
  if s.status is distinct from 'active' or s.period_end is null or s.period_end <= now() then return; end if;
  select pl.branch_usd * 50 * case when s.cycle = 'year' then 10 else 1 end into full_
    from plans pl where pl.key = s.plan and 'branches' = any (pl.features);
  if full_ is null then return; end if;
  cycle_len := extract(epoch from (s.period_end - (s.period_end - case s.cycle when 'year' then interval '1 year' else interval '1 month' end)));
  return query
    select b.id, b.name, b.branch_paid_until, greatest(now(), coalesce(b.branch_paid_until, now())),
           least(full_, ceil(full_ * extract(epoch from (s.period_end - greatest(now(), coalesce(b.branch_paid_until, now())))) / cycle_len))::int
    from shops b
    where b.main_shop_id = p_main and b.deleted_at is null and coalesce(b.branch_paid_until, '-infinity') < s.period_end
    order by b.created_at;
end $$;

/** The main shop's branches with their state, and what paying the branches now costs. Owner only. */
create or replace function shop_branches(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me shops; main_id uuid; s subscriptions; per int;
begin
  perform require_owner(p_shop);
  select * into me from shops where id = p_shop;
  main_id := coalesce(me.main_shop_id, me.id);
  s := effective_subscription(main_id, now());
  select pl.branch_usd * 50 * case when s.cycle = 'year' then 10 else 1 end into per
    from plans pl where pl.key = s.plan and 'branches' = any (pl.features);
  return jsonb_build_object(
    'is_branch', me.main_shop_id is not null,
    'main', (select jsonb_build_object('id', m.id, 'name', m.name) from shops m where m.id = main_id),
    'allowed', per is not null,
    'per_branch', per, 'cycle', s.cycle,
    'period_end', case when s.status = 'active' then s.period_end end,
    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'area', b.area,
                   'is_verified', b.is_verified, 'state', sub_state(b.id), 'paid_until', b.branch_paid_until) order by b.created_at)
                 from shops b where b.main_shop_id = main_id and b.deleted_at is null), '[]'::jsonb),
    'due', coalesce((select jsonb_agg(jsonb_build_object('id', l.branch_id, 'name', l.name, 'from', l.from_at, 'egp', l.egp))
                     from branch_fee_lines(main_id) l), '[]'::jsonb),
    'due_egp', (select coalesce(sum(l.egp), 0)::int from branch_fee_lines(main_id) l));
end $$;

/** One invoice for every branch not yet paid up to the main shop's period end, paid by transfer like a plan. */
create or replace function branch_fees_order(p_main uuid, p_method text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m shops; s subscriptions; total int; ids uuid[]; inv invoices; t jsonb := pay_targets();
begin
  perform require_owner(p_main);
  select * into m from shops where id = p_main for update;
  if m.main_shop_id is not null then raise exception 'ادفع رسوم الفروع من المحل الرئيسي.' using errcode = 'P0001'; end if;
  perform apply_scheduled_plan(p_main);
  if exists (select 1 from invoices where shop_id = p_main and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  s := effective_subscription(p_main, now());
  select coalesce(sum(egp), 0)::int, array_agg(branch_id) into total, ids from branch_fee_lines(p_main);
  if total <= 0 or ids is null then raise exception 'مفيش رسوم فروع مطلوبة دلوقتي.' using errcode = 'P0001'; end if;
  if p_method not in ('vodafone_cash', 'instapay') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
  if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
    raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
  end if;
  update invoices set status = 'void' where shop_id = p_main and status = 'pending';   -- frees what an old order held
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key,
                        kind, branch_ids, change_from_end)
  values (p_main, s.plan, s.cycle, round(total / 50.0)::int, round(total / 50.0)::int, 0, 50, now(), total, p_method,
          'branches-' || gen_random_uuid(), 'branches', ids, s.period_end)
  returning * into inv;
  return to_jsonb(inv) || jsonb_build_object('plan_name', 'رسوم الفروع', 'targets', t);
end $$;

-- live version: 20261212000233_prorated_plan_changes.sql; a branch fee invoice pays its branches up to the
-- period end it was quoted for and changes nothing else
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

-- live version: 20261212000233_prorated_plan_changes.sql; adds the main shop of a branch, main shops first
create or replace function my_shops() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_verified', s.is_verified,
                                               'is_open', s.is_open, 'owner', s.owner_id = auth.uid(), 'state', sub_state(s.id),
                                               'plan', su.plan, 'tier', pl.tier, 'mode', pl.mode, 'plan_name', pl.name,
                                               'limit', pl.monthly_tickets, 'auto_accept', (s.auto_accept and 'auto_accept' = any(pl.features)),
                                               'home_service', s.home_service, 'home_radius_km', s.home_radius_km,
                                               'used', coalesce((select tickets from shop_usage where shop_id = s.id and month = month_key(now())), 0),
                                               'main_shop_id', s.main_shop_id)
                            order by s.main_shop_id is not null, s.created_at), '[]'::jsonb)
  from shops s
  cross join lateral effective_subscription(s.id, now()) su
  left join plans pl on pl.key = su.plan
  where s.owner_id = auth.uid() or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = auth.uid())
$$;

-- live version: 20261212000235_plan_payment_history_refunds.sql; branch fee invoices show as «رسوم الفروع»
create or replace function plan_payment_history(p_shop uuid, p_before timestamptz default null, p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  perform require_owner(p_shop);
  return (
    with page as (
      select i.created_at, jsonb_build_object('id', i.id, 'number', i.number, 'plan', i.plan,
               'plan_name', case when i.kind = 'branches' then 'رسوم الفروع' else p.name end, 'kind', i.kind, 'cycle', i.cycle,
               'egp', i.egp, 'provider', i.provider, 'status', i.status, 'plan_change', i.plan_change,
               'created_at', i.created_at, 'settled_at', i.settled_at, 'period_start', i.period_start, 'period_end', i.period_end,
               'reject_reason', i.reject_reason, 'refunded', invoice_refunded(i.id)) as x
      from invoices i join plans p on p.key = i.plan
      where i.shop_id = p_shop and (i.status in ('paid', 'failed') or (i.status = 'pending' and i.submitted_at is not null))
        and (p_before is null or i.created_at < p_before)
      order by i.created_at desc limit lim + 1)
    select jsonb_build_object(
      'items', coalesce((select jsonb_agg(x order by created_at desc) from (select * from page order by created_at desc limit lim) a), '[]'::jsonb),
      'more', (select count(*) from page) > lim));
end $$;

-- live version: 20261212000235_plan_payment_history_refunds.sql; adds the kind and the branches a fee invoice paid
/** One paid plan invoice, for printing or saving as PDF: the shop owner, or a payments admin. */
create or replace function plan_invoice(p_invoice uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare inv invoices; s shops; p plans;
begin
  select * into inv from invoices where id = p_invoice;
  if inv.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  if not platform_can('payments') then perform require_owner(inv.shop_id); end if;
  if inv.status <> 'paid' then raise exception 'الفاتورة بتطلع بعد ما الدفعة تتأكد.' using errcode = 'P0001'; end if;
  select * into s from shops where id = inv.shop_id;
  select * into p from plans where key = inv.plan;
  return jsonb_build_object(
    'id', inv.id, 'number', inv.number, 'status', inv.status, 'created_at', inv.created_at, 'settled_at', inv.settled_at,
    'kind', inv.kind, 'branches', (select coalesce(jsonb_agg(b.name order by b.created_at), '[]'::jsonb) from shops b where b.id = any (coalesce(inv.branch_ids, '{}'))),
    'plan', inv.plan, 'plan_name', p.name, 'plan_name_en', p.name_en, 'cycle', inv.cycle, 'plan_change', inv.plan_change,
    'period_start', inv.period_start, 'period_end', inv.period_end,
    'egp', inv.egp, 'discount_pct', inv.discount_pct, 'coupon', inv.coupon, 'coupon_pct', inv.coupon_pct,
    'coupon_amount', inv.coupon_amount, 'free_months', inv.free_months, 'ref_credits', inv.ref_credits,
    'provider', inv.provider, 'payer_ref', inv.payer_ref,
    'shop', jsonb_build_object('name', s.name, 'area', s.area,
                               'owner', (select full_name from profiles where id = s.owner_id)),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object('egp', r.egp, 'method', r.method, 'ref', r.ref,
                                                             'reason', r.reason, 'at', r.created_at) order by r.created_at)
                         from plan_refunds r where r.invoice_id = inv.id), '[]'::jsonb),
    'refunded', invoice_refunded(inv.id));
end $$;

do $$
begin
  revoke all on function invoices_branch_guard(), branch_fee_lines(uuid) from public, anon, authenticated;
  revoke all on function effective_subscription(uuid, timestamptz), settle_invoice(uuid, boolean, text) from public, anon, authenticated;
  revoke all on function branch_create(uuid, text, text), shop_branches(uuid), branch_fees_order(uuid, text), my_shops(),
    plan_payment_history(uuid, timestamptz, int), plan_invoice(uuid) from public, anon;
  grant execute on function branch_create(uuid, text, text), shop_branches(uuid), branch_fees_order(uuid, text), my_shops(),
    plan_payment_history(uuid, timestamptz, int), plan_invoice(uuid) to authenticated;
end $$;
