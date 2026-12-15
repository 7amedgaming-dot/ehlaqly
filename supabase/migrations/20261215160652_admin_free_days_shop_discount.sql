-- A3.7 owner money rules (2026-12-15): no part payments; free days by the team (up to 30 each time, more by a super
-- admin only); a % discount for one shop on its next N monthly payments, never added to another discount (the bigger
-- one counts); a full refund either keeps the plan or stops it now, chosen each time.

alter table subscriptions
  add column deal_pct int check (deal_pct between 1 and 90),
  add column deal_months_left int not null default 0 check (deal_months_left between 0 and 12);
alter table invoices add column shop_pct int;   -- set when the shop's own discount made this price

alter table shop_plan_admin_changes drop constraint shop_plan_admin_changes_kind_check;
alter table shop_plan_admin_changes
  add constraint shop_plan_admin_changes_kind_check check (kind in ('plan', 'limits', 'free_days', 'deal', 'refund_stop')),
  add column days int, add column pct int, add column months int;

-- The price -------------------------------------------------------------------------------------------------
/** Monthly price for this shop. base_* keep the price without the shop's own discount, for a coupon to compete with it. */
create or replace function plan_quote_for(p_shop uuid, p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q jsonb := plan_quote(p_plan, p_cycle); first_ boolean; deal int; price int;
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

-- live version: 20261214204217_subscription_v2_proration_paid_version.sql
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
  if exists (select 1 from subscription_v2.release_gate where singleton and v2_enabled) then
    select (i.usd_full * i.egp_per_usd)::int into current_full
    from shops b
    join subscription_v2.paid_periods x on x.shop_id = coalesce(b.main_shop_id, b.id) and x.valid_from <= now()
    join invoices i on i.id = x.invoice_id and i.status = 'paid'
    where b.id = p_shop and x.plan_key = s.plan and i.cycle = s.cycle
    order by x.valid_from desc, x.settled_at desc, x.invoice_id desc limit 1;
  end if;
  current_full := coalesce(current_full, ((plan_quote(s.plan, s.cycle))->>'egp_full')::int);
  difference := ceil(greatest(0, (q->>'egp_full')::int - current_full) * remaining / cycle_length);
  -- the difference to pay is a share of the full prices: the shop's own discount is for a whole month only
  return (q - array['base_egp', 'base_usd', 'base_pct', 'shop_pct']) || jsonb_build_object('kind', 'upgrade', 'effective_at', now(), 'period_end', s.period_end,
                                 'egp', difference, 'usd', round(difference / (q->>'egp_per_usd')::numeric),
                                 'discount_pct', 0, 'first_month', false);
end $$;

-- live version: 20261212000324_paymob_plan_payments.sql
create or replace function plan_order_with_provider(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text, p_online boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets(); c coupons; code text; pct int := 0; amount int := 0; months int := 0;
        egp int; usd int; base int; base_usd int; deal int; method text := p_method; refs int := 0; total int; previous subscriptions;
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
  base := coalesce(q->>'base_egp', q->>'egp')::int;   -- without the shop's own discount
  base_usd := coalesce(q->>'base_usd', q->>'usd')::int;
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
    usd := case when amount = 0 then round(base_usd * (100 - total) / 100.0)
                when base = 0 then 0
                else round(base_usd * egp / base::numeric) end;
    -- the shop's own discount never adds to a code or a referral credit: the lower price counts, the other stays unused
    if q ? 'shop_pct' and (q->>'egp')::int < egp then
      deal := (q->>'shop_pct')::int; egp := (q->>'egp')::int; usd := (q->>'usd')::int;
      code := null; pct := 0; amount := 0; refs := 0;
    end if;
  end if;
  if egp = 0 then
    method := 'coupon';   -- nothing to pay
  else
    if p_method not in ('vodafone_cash', 'instapay') and not (p_online and p_method = 'paymob') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
    if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
      raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
    end if;
  end if;
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key,
                        coupon, coupon_pct, coupon_amount, free_months, ref_credits,
                        plan_change, change_from_plan, change_from_end, shop_pct)
  values (p_shop, p_plan, p_cycle, usd, (q->>'usd_full')::int, coalesce(deal, (q->>'base_pct')::int, (q->>'discount_pct')::int), (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, egp, method, (case when p_online and method = 'paymob' then 'paymob-' else 'manual-' end) || gen_random_uuid(), code, nullif(pct, 0), nullif(amount, 0),
          nullif(months, 0), refs, q->>'kind',
          case when q ? 'kind' then previous.plan end, case when q ? 'kind' then previous.period_end end, deal)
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

/** One paid month uses one month of the shop's discount. */
create function subscription_deal_used() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update subscriptions set deal_months_left = greatest(deal_months_left - 1, 0) where shop_id = new.shop_id;
  return null;
end $$;
create trigger invoices_deal_used after update of status on invoices for each row
  when (new.status = 'paid' and old.status is distinct from 'paid' and new.shop_pct is not null)
  execute function subscription_deal_used();

-- The team's actions ------------------------------------------------------------------------------------------
/** Internal: locks and checks the shop for a money action by the team, and returns its subscription. */
create function admin_money_shop(p_shop uuid, p_reason text) returns subscriptions
language plpgsql security definer set search_path = public as $$
declare sh shops; su subscriptions;
begin
  if not platform_can('payments', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 180 then
    raise exception 'اكتب سبب الإجراء من ٣ لـ١٨٠ حرف.' using errcode = 'P0001';
  end if;
  select * into sh from shops where id = p_shop and deleted_at is null for update;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  if sh.main_shop_id is not null then
    raise exception 'الفرع بيمشي على اشتراك المحل الرئيسي. اعملها من المحل الرئيسي.' using errcode = 'P0001';
  end if;
  perform apply_scheduled_plan(p_shop);
  select * into su from subscriptions where shop_id = p_shop for update;
  if not found then raise exception 'المحل لسه ماعندوش اشتراك.' using errcode = 'P0001'; end if;
  return su;
end $$;

/** Free days: no invoice, no revenue. Added after the running period, or from now when it ended. */
create function admin_shop_free_days(p_shop uuid, p_days int, p_reason text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare su subscriptions; until_ timestamptz;
begin
  su := admin_money_shop(p_shop, p_reason);
  if p_days is null or p_days not between 1 and 365 then raise exception 'عدد الأيام من ١ لـ٣٦٥.' using errcode = 'P0001'; end if;
  if p_days > 30 and platform_role(auth.uid()) is distinct from 'super_admin' then
    raise exception 'أكتر من ٣٠ يوم للسوبر أدمن بس.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  if su.next_plan_invoice is not null then
    raise exception 'فيه تغيير باقة مدفوع مستني الفترة الجاية. استنى لما يبدأ أو رجّع الفلوس الأول.' using errcode = 'P0001';
  end if;
  -- an upgrade or branch fee was priced up to the current end date
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null and change_from_end is not null) then
    raise exception 'فيه دفعة بتتراجع محسوبة على نهاية الاشتراك الحالية. راجعها الأول.' using errcode = 'P0001';
  end if;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending' and submitted_at is null and change_from_end is not null;
  if su.status = 'trial' then
    until_ := greatest(now(), su.trial_ends_at) + make_interval(days => p_days);
    update subscriptions set trial_ends_at = until_, updated_at = now() where shop_id = p_shop;
  else
    until_ := greatest(now(), su.period_end) + make_interval(days => p_days);
    update subscriptions set status = 'active', period_end = until_, updated_at = now() where shop_id = p_shop;
    update shops set branch_paid_until = until_ where main_shop_id = p_shop and su.period_end > now() and branch_paid_until >= su.period_end;
  end if;
  insert into shop_plan_admin_changes (shop_id, actor, kind, days, reason) values (p_shop, auth.uid(), 'free_days', p_days, btrim(p_reason));
  perform notify_user((select owner_id from shops where id = p_shop), p_shop, 'ok', 'اتضافلك أيام مجانية',
    format('اتضاف %s يوم ببلاش على اشتراكك.', p_days));
  return until_;
end $$;

/** The shop's own discount on its next monthly payments. p_pct null ends it. Invoices already made keep their price. */
create function admin_shop_set_deal(p_shop uuid, p_pct int, p_months int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform admin_money_shop(p_shop, p_reason);
  if p_pct is not null and p_pct not between 1 and 90 then raise exception 'الخصم من ١٪ لـ٩٠٪.' using errcode = 'P0001'; end if;
  if p_pct is not null and (p_months is null or p_months not between 1 and 12) then
    raise exception 'عدد الشهور من ١ لـ١٢.' using errcode = 'P0001';
  end if;
  update subscriptions set deal_pct = p_pct, deal_months_left = case when p_pct is null then 0 else p_months end, updated_at = now()
    where shop_id = p_shop;
  insert into shop_plan_admin_changes (shop_id, actor, kind, pct, months, reason)
  values (p_shop, auth.uid(), 'deal', p_pct, case when p_pct is not null then p_months end, btrim(p_reason));
  if p_pct is not null then
    perform notify_user((select owner_id from shops where id = p_shop), p_shop, 'ok', 'ليك خصم على الاشتراك',
      format('خصم %s%% على الدفع الشهري لـ%s.', p_pct, months_label(p_months)));
  end if;
end $$;

-- p_stop: the plan ends with a full refund
drop function admin_refund_payment(uuid, int, text, text, text);
-- live version: 20261212000235_plan_payment_history_refunds.sql
create or replace function admin_refund_payment(p_invoice uuid, p_egp int, p_method text, p_ref text, p_reason text, p_stop boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv invoices; sid uuid; done int; rf plan_refunds; su subscriptions; end_ timestamptz; why text := left(trim(coalesce(p_reason, '')), 200);
begin
  if not platform_can('payments', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select shop_id into sid from invoices where id = p_invoice;
  if sid is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = sid for update;
  select * into inv from invoices where id = p_invoice for update;
  if inv.status <> 'paid' or inv.egp <= 0 then
    raise exception 'الاسترداد بيكون على فاتورة مدفوعة بس.' using errcode = 'P0001';
  end if;
  if p_egp is null or p_egp <= 0 then raise exception 'اكتب المبلغ اللي رجع.' using errcode = 'P0001'; end if;
  if p_method is null or p_method not in ('vodafone_cash', 'instapay', 'bank', 'cash') then
    raise exception 'اختار الفلوس رجعت إزاي.' using errcode = 'P0001';
  end if;
  if length(why) < 3 then raise exception 'اكتب سبب الاسترداد.' using errcode = 'P0001'; end if;
  done := invoice_refunded(inv.id);
  if done + p_egp > inv.egp then
    raise exception 'المبلغ أكبر من اللي فاضل في الفاتورة (% جنيه).', inv.egp - done using errcode = 'P0001', hint = 'refund_too_much';
  end if;
  if p_stop then
    if done + p_egp < inv.egp then raise exception 'وقف الاشتراك بيكون مع رجوع المبلغ كله.' using errcode = 'P0001'; end if;
    if inv.kind = 'branches' or inv.plan_change = 'upgrade' then
      raise exception 'الفاتورة دي فرق ترقية أو رسوم فروع، فمش بتوقف الاشتراك. سجّل الاسترداد من غير وقف.' using errcode = 'P0001';
    end if;
    perform apply_scheduled_plan(inv.shop_id);
    select * into su from subscriptions where shop_id = inv.shop_id for update;
    if su.next_plan_invoice = inv.id then   -- paid ahead, not started: the running plan finishes as it is
      update subscriptions set next_plan_invoice = null, updated_at = now() where shop_id = inv.shop_id;
    elsif su.next_plan_invoice is not null then
      raise exception 'فيه تغيير باقة مدفوع مستني الفترة الجاية. استنى لما يبدأ أو رجّع الفلوس الأول.' using errcode = 'P0001';
    elsif su.status = 'active' and inv.period_end > now() then
      if inv.period_start > now() then
        end_ := su.period_end - (inv.period_end - inv.period_start);   -- a later month: only that month goes
      else   -- the running month: stop now, and keep only months paid by other invoices
        select now() + coalesce(sum(i.period_end - greatest(now(), i.period_start)), interval '0') into end_
          from invoices i where i.shop_id = inv.shop_id and i.id <> inv.id and i.kind = 'plan' and i.status = 'paid'
            and i.plan_change is distinct from 'upgrade' and i.period_end > now();
      end if;
      -- «canceled», not only an earlier end date: that would still give the 7 days of grace
      update subscriptions set period_end = greatest(end_, now()), status = case when end_ <= now() then 'canceled' else status end,
        temp_until = null, auto_renew = false, renew_approved_at = null, updated_at = now() where shop_id = inv.shop_id;
    end if;
    insert into shop_plan_admin_changes (shop_id, actor, kind, from_plan, reason)
    values (inv.shop_id, auth.uid(), 'refund_stop', inv.plan, left(why, 180));
  end if;
  insert into plan_refunds (invoice_id, egp, method, ref, reason, refunded_by)
  values (inv.id, p_egp, p_method, nullif(left(trim(coalesce(p_ref, '')), 80), ''), why, auth.uid())
  returning * into rf;
  insert into subscription_payment_emails (invoice_id, event, refund_id) values (inv.id, 'refund', rf.id);
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'info', 'رجّعنالك فلوس',
    format('رجعلك %s جنيه من فاتورة الاشتراك رقم %s. السبب: %s', p_egp, inv.number, why)
      || case when p_stop then ' المدة بتاعة الفاتورة دي وقفت.' else '' end);
  return jsonb_build_object('id', rf.id, 'egp', rf.egp, 'refunded', done + p_egp, 'left', inv.egp - done - p_egp);
end $$;

-- live version: 20261212000308_shop_plan_overrides.sql
create or replace function admin_shop_plan_changes(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('plans.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'from_plan', c.from_plan, 'to_plan', c.to_plan,
      'max_staff', c.max_staff, 'max_chairs', c.max_chairs, 'monthly_tickets', c.monthly_tickets, 'days', c.days, 'pct', c.pct, 'months', c.months, 'reason', c.reason,
      'by', coalesce(p.full_name, '—'), 'at', c.created_at) order by c.created_at desc)
    from (select * from shop_plan_admin_changes where shop_id = p_shop order by created_at desc limit 20) c
    left join profiles p on p.id = c.actor), '[]'::jsonb);
end $$;

-- live version: 20261214043512_shop_code_show_and_search.sql
create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
        q_code text := digits_norm(trim(coalesce(p_q, '')));
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'shop_code', s.shop_code, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge,
             'admin_hidden', s.admin_hidden, 'admin_suspended', s.admin_suspended, 'is_open', s.is_open, 'state', sub_state(s.id),
             'featured_until', case when s.featured_until > now() then s.featured_until end,
             'featured_start_day', (s.featured_from at time zone 'Africa/Cairo')::date,
             'featured_end_day', case when s.featured_until > now() then ((s.featured_until - interval '1 microsecond') at time zone 'Africa/Cairo')::date end,
             'featured_order', s.featured_order,
             'plan', pl.name, 'plan_key', su.plan, 'deal_pct', case when su.deal_months_left > 0 then su.deal_pct end, 'deal_months_left', su.deal_months_left, 'main_shop_id', s.main_shop_id,
             'plan_limits', jsonb_build_object('max_staff', pl.max_staff, 'max_chairs', pl.max_chairs, 'monthly_tickets', pl.monthly_tickets),
             'overrides', case when o.shop_id is null then null else jsonb_build_object('max_staff', o.max_staff, 'max_chairs', o.max_chairs,
               'monthly_tickets', o.monthly_tickets, 'reason', o.reason, 'updated_at', o.updated_at) end,
             'owner', p.full_name, 'phone', p.phone,
             -- a real address only: not the phone sign-in or a deleted login; else the recovery e-mail
             'email', coalesce((select lower(to_jsonb(au) ->> 'email') from auth.users au where au.id = s.owner_id
                                  and (to_jsonb(au) ->> 'email') !~* '@(phone|deleted)\.ehlaqly\.app$'),
                               (select r.email from recovery_emails r where r.user_id = s.owner_id)), 'created_at', s.created_at, 'deleted_at', s.deleted_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days'),
             'used', coalesce(u.tickets, 0), 'limit', coalesce(o.monthly_tickets, pl.monthly_tickets),
             'usage_pct', case when coalesce(o.monthly_tickets, pl.monthly_tickets) is null then null
                               else round(coalesce(u.tickets, 0) * 100.0 / coalesce(o.monthly_tickets, pl.monthly_tickets))::int end) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join plans pl on pl.key = su.plan
         left join shop_plan_overrides o on o.shop_id = s.id
         left join shop_usage u on u.shop_id = s.id and u.month = month_key(now())
    where ((q_code ~ '^[0-9]{3,9}$' and s.shop_code = q_code::int) or s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q)
      and not is_test_profile(s.owner_id)
    order by s.deleted_at is not null, s.created_at desc limit 200) y), '[]'::jsonb);
end $$;

revoke all on function admin_money_shop(uuid, text), subscription_deal_used(), admin_shop_free_days(uuid, int, text),
  admin_shop_set_deal(uuid, int, int, text), admin_refund_payment(uuid, int, text, text, text, boolean) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function admin_money_shop(uuid, text), subscription_deal_used() from anon, authenticated;
    revoke all on function admin_shop_free_days(uuid, int, text), admin_shop_set_deal(uuid, int, int, text),
      admin_refund_payment(uuid, int, text, text, text, boolean) from anon;
    grant execute on function admin_shop_free_days(uuid, int, text), admin_shop_set_deal(uuid, int, int, text),
      admin_refund_payment(uuid, int, text, text, text, boolean) to authenticated;
  end if;
end $$;
