-- V2 phase 05 part 3 (#501, #368): what the booking add-on screens need.
-- Only shops enrolled in V2 on a paid plan can order; every other shop gets «available: false».
--  * quota_addon_status / quota_addon_cancel: the owner's balance, options and open order.
--  * An open add-on order is no longer reported as the shop's open plan order.
--  * Payment lists, invoices and e-mails name the add-on instead of the plan.
--  * A full refund can take the extra bookings back. Before this, «stop» on an add-on invoice stopped the plan.

-- Credits taken back by a full refund. The grant itself is kept as the record of what was paid.
create table subscription_v2.quota_credit_reversals (
  purchase_id uuid primary key references subscription_v2.quota_credit_grants(purchase_id) on delete cascade,
  reason text not null,
  reversed_by uuid not null,
  reversed_at timestamptz not null default statement_timestamp()
);
alter table subscription_v2.quota_credit_reversals enable row level security;
revoke all on subscription_v2.quota_credit_reversals from public, anon, authenticated, service_role;

-- What an invoice is for, where a list shows the plan name.
create function subscription_v2.invoice_item_name(p_invoice uuid, p_kind text, p_plan_name text) returns text
language sql stable security invoker set search_path = pg_catalog as $$
  select case when p_kind = 'quota_addon'
    then 'حجوزات إضافية' || coalesce((select ': ' || o.quantity from subscription_v2.quota_addon_orders o where o.invoice_id = p_invoice), '')
    else p_plan_name end
$$;
revoke all on function subscription_v2.invoice_item_name(uuid, text, text) from public, anon, authenticated, service_role;

/** Owner: this shop's bookings in the current cycle, what can be added, and an open add-on order. */
create function public.quota_addon_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare base_ int; cap_ bigint; cs date; pending_ jsonb;
begin
  perform require_owner(p_shop);
  if not subscription_v2.is_v2_shop(p_shop) then return jsonb_build_object('available', false, 'pending', null); end if;
  cs := subscription_v2.quota_cycle_start(p_shop, now());
  -- An order nobody paid for is dropped once its cycle ends: the team could not confirm it any more.
  select (to_jsonb(i) - 'admin_note') || jsonb_build_object('quantity', o.quantity, 'cycle_end_exclusive', o.cycle_end_exclusive)
    into pending_
    from invoices i join subscription_v2.quota_addon_orders o on o.invoice_id = i.id
    where i.shop_id = p_shop and i.status = 'pending' and i.kind = 'quota_addon'
      and (i.submitted_at is not null or i.resubmit_reason is not null or o.cycle_start = cs)
    order by i.created_at desc limit 1;
  base_ := ticket_limit(p_shop, now());
  -- The same conditions as quota_addon_order and quote_quota_addon.
  if sub_state((select coalesce(main_shop_id, id) from shops where id = p_shop), now()) not in ('active', 'grace')
     or (effective_subscription(p_shop, now())).plan is not distinct from 'system' or coalesce(base_, 0) <= 0 then
    return jsonb_build_object('available', false, 'pending', pending_, 'targets', pay_targets());
  end if;
  cap_ := subscription_v2.quota_capacity(p_shop, now());
  return jsonb_build_object('available', true, 'capacity', cap_, 'extra', cap_ - base_,
    'used', coalesce((select u.tickets from subscription_v2.quota_usage u where u.shop_id = p_shop and u.cycle_start = cs), 0),
    'cycle_end_exclusive', subscription_v2.cycle_day((cs + interval '1 month')::date,
      extract(day from subscription_v2.quota_anchor(p_shop, now()) at time zone 'Africa/Cairo')::int),
    'options', (select coalesce(jsonb_agg(jsonb_build_object('quantity', a.quantity, 'egp', a.egp) order by a.quantity), '[]'::jsonb)
                from subscription_v2.quota_addon_options a),
    'pending', pending_, 'targets', pay_targets());
end $$;

/** Owner: drop an add-on order nobody paid for. An open plan order is left alone. */
create function public.quota_addon_cancel(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and kind = 'quota_addon' and submitted_at is not null) then
    raise exception 'بعت الدفعة بالفعل، وهي بتتراجع. استنى التأكيد.' using errcode = 'P0001', hint = 'payment_sent';
  end if;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending' and kind = 'quota_addon';
end $$;
revoke all on function public.quota_addon_status(uuid), public.quota_addon_cancel(uuid) from public, anon;
grant execute on function public.quota_addon_status(uuid), public.quota_addon_cancel(uuid) to authenticated;

-- live version: 20261214054128_subscription_v2_anniversary_quota_cycle.sql; credits taken back by a refund no longer count
create or replace function subscription_v2.quota_capacity(p_shop uuid,p_at timestamptz)
returns bigint language sql stable security invoker set search_path=pg_catalog as $$
  select case when b.lim is null then null when b.lim<=0 then 0::bigint
    else b.lim::bigint + coalesce((select sum(g.quantity) from subscription_v2.quota_credit_grants g
      where g.shop_id=p_shop and g.cycle_start=subscription_v2.quota_cycle_start(p_shop,p_at)
        and not exists (select 1 from subscription_v2.quota_credit_reversals r where r.purchase_id=g.purchase_id)),0) end
  from (select public.ticket_limit(p_shop,p_at) as lim) b
$$;

-- live version: 20261212000326_manual_payment_review.sql; an open add-on order is not the open plan order
create or replace function plan_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; tu timestamptz;
begin
  perform require_owner(p_shop);
  s := effective_subscription(p_shop, now());
  select temp_until into tu from subscriptions where shop_id = p_shop and temp_until > now();
  return jsonb_build_object(
    'state', sub_state(p_shop),
    'sub', case when s.shop_id is not null then jsonb_build_object('plan', s.plan, 'cycle', s.cycle,
      'status', s.status, 'trial_ends_at', s.trial_ends_at, 'period_end', s.period_end, 'temp_until', tu) end,
    'scheduled', (select jsonb_build_object('plan', i.plan, 'cycle', i.cycle, 'effective_at', i.period_start)
      from invoices i where i.id = s.next_plan_invoice),
    'pending', (select (to_jsonb(i) - 'admin_note') || jsonb_build_object('plan_name', p.name) from invoices i join plans p on p.key = i.plan
                where i.shop_id = p_shop and i.status = 'pending' and i.kind <> 'quota_addon' order by i.created_at desc limit 1),
    'last', (select jsonb_agg(x order by x->>'created_at' desc) from (
               select (to_jsonb(i) - 'admin_note') || jsonb_build_object('plan_name', p.name) as x from invoices i join plans p on p.key = i.plan
               where i.shop_id = p_shop and i.status in ('paid', 'failed') and i.kind <> 'quota_addon' order by i.created_at desc limit 5) y),
    'targets', pay_targets());
end $$;

-- live version: 20261212000105_plan_order_cancel.sql; cancels the plan or branch order only; an add-on has its own cancel
create or replace function plan_order_cancel(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform require_owner(p_shop);
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and kind <> 'quota_addon' and submitted_at is not null) then
    raise exception 'بعت الدفعة بالفعل، وهي بتتراجع. استنى التأكيد.' using errcode = 'P0001', hint = 'payment_sent';
  end if;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending' and kind <> 'quota_addon' and submitted_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'مفيش طلب اشتراك مفتوح.' using errcode = 'P0001', hint = 'no_order'; end if;
end $$;

-- live version: 20261212000236_branches_billing.sql; names the add-on
create or replace function plan_payment_history(p_shop uuid, p_before timestamptz default null, p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  perform require_owner(p_shop);
  return (
    with page as (
      select i.created_at, jsonb_build_object('id', i.id, 'number', i.number, 'plan', i.plan,
               'plan_name', case when i.kind = 'branches' then 'رسوم الفروع' else subscription_v2.invoice_item_name(i.id, i.kind, p.name) end, 'kind', i.kind, 'cycle', i.cycle,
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

-- live version: 20261212000236_branches_billing.sql; names the add-on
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
    'plan', inv.plan, 'plan_name', subscription_v2.invoice_item_name(inv.id, inv.kind, p.name), 'plan_name_en', p.name_en, 'cycle', inv.cycle, 'plan_change', inv.plan_change,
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

-- live version: 20261212000235_plan_payment_history_refunds.sql; names the add-on
create or replace function claim_subscription_payment_emails() returns jsonb
language sql security definer set search_path = public as $$
  with candidates as (
    select id from subscription_payment_emails where sent_at is null and retry_at <= now()
    order by retry_at, created_at, id limit 12 for update skip locked
  ), claimed as (
    update subscription_payment_emails q set attempts = q.attempts + 1, retry_at = now() + interval '5 minutes'
    from candidates c where q.id = c.id returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'attempt', c.attempts, 'event', c.event,
    'invoice', i.id, 'shop', s.name, 'plan', subscription_v2.invoice_item_name(i.id, i.kind, p.name), 'kind', i.kind, 'method', i.provider, 'amount', i.egp, 'at', c.created_at,
    'number', i.number, 'cycle', i.cycle, 'period_start', i.period_start, 'period_end', i.period_end,
    'to', case when c.event in ('receipt', 'refund') then account_email(s.owner_id) end,
    'refund', case when r.id is not null then jsonb_build_object('egp', r.egp, 'method', r.method, 'reason', r.reason,
                                                                  'total', invoice_refunded(i.id)) end)), '[]'::jsonb)
  from claimed c join invoices i on i.id = c.invoice_id join shops s on s.id = i.shop_id join plans p on p.key = i.plan
  left join plan_refunds r on r.id = c.refund_id
$$;

-- live version: 20261212000336_admin_payments_center.sql; names the add-on, its end date, and whether its cycle already ended
create or replace function admin_pending_payments() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop_id', s.id, 'shop', s.name, 'owner', pr.full_name,
                     'owner_phone', pr.phone, 'plan', subscription_v2.invoice_item_name(i.id, i.kind, p.name), 'cycle', i.cycle, 'kind', i.kind,
                     'addon', (select jsonb_build_object('until', o.cycle_end_exclusive,
                         'late', o.cycle_start is distinct from subscription_v2.quota_cycle_start(i.shop_id, now()))
                       from subscription_v2.quota_addon_orders o where o.invoice_id = i.id),
                     'egp', i.egp, 'method', i.provider, 'payer', i.payer, 'ref', i.payer_ref, 'submitted_at', i.submitted_at,
                     'pay_to', i.pay_to, 'note', i.admin_note,
                     'has_receipt', exists (select 1 from subscription_transfer_receipts r where r.invoice_id = i.id),
                     'temp_until', case when su.temp_invoice = i.id and su.temp_until > now() then su.temp_until end,
                     'paid_before', (select count(*) from invoices o where o.shop_id = i.shop_id and o.status = 'paid'),
                     'refused_before', (select count(*) from invoices o where o.shop_id = i.shop_id and o.status = 'failed'),
                     -- the same picture on a refused order, or the same sender paying for another shop: worth a second look
                     'same_receipt_refused', exists (select 1 from subscription_transfer_receipts r
                         join subscription_transfer_receipts r2 on r2.sha256 = r.sha256 and r2.invoice_id <> r.invoice_id
                         where r.invoice_id = i.id),
                     'payer_other_shops', (select count(distinct o.shop_id) from invoices o
                         where o.payer = i.payer and o.shop_id <> i.shop_id and o.status in ('pending', 'paid')),
                     -- the same transfer reference on another order: one transfer must not pay twice
                     'same_ref_other', (i.payer_ref is not null and exists (select 1 from invoices o where o.id <> i.id
                         and lower(o.payer_ref) = lower(i.payer_ref) and o.status in ('pending', 'paid'))))
                   order by i.submitted_at)
                   from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan
                   left join profiles pr on pr.id = s.owner_id left join subscriptions su on su.shop_id = i.shop_id
                   where i.status = 'pending' and i.submitted_at is not null), '[]'::jsonb);
end $$;

-- live version: 20261212000336_admin_payments_center.sql; names the add-on
create or replace function admin_payments_search(
  p_status text default null, p_from date default null, p_to date default null, p_q text default null, p_limit int default 100
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q text := nullif(left(btrim(coalesce(p_q, '')), 80), '');
  lim int := least(greatest(coalesce(p_limit, 100), 1), 500);
  from_at timestamptz := (p_from::timestamp at time zone 'Africa/Cairo');
  to_at timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_status is not null and p_status not in ('waiting', 'proof_needed', 'paid', 'failed', 'void') then
    raise exception 'الحالة مش مظبوطة.' using errcode = '22023';
  end if;
  return (
    with base as (
      select i.*, s.name as shop_name, p.name as plan_name,
             case when i.status = 'pending' and i.submitted_at is not null then 'waiting'
                  when i.status = 'pending' then 'proof_needed' else i.status end as state,
             coalesce(i.settled_at, i.submitted_at, i.created_at) as at
      from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan
      where i.provider in ('vodafone_cash', 'instapay')
        and (from_at is null or coalesce(i.settled_at, i.submitted_at, i.created_at) >= from_at)
        and (to_at is null or coalesce(i.settled_at, i.submitted_at, i.created_at) < to_at)
        and (q is null or strpos(lower(s.name), lower(q)) > 0 or i.payer = q or lower(i.payer_ref) = lower(q)
             or (q ~ '^[0-9]{1,12}$' and i.number = q::bigint))
        -- an unpaid order nobody sent money for is only listed when asked for
        and (i.status <> 'pending' or i.submitted_at is not null or i.resubmit_reason is not null or p_status = 'proof_needed')
    )
    select jsonb_build_object(
      'counts', (select coalesce(jsonb_object_agg(state, n), '{}'::jsonb) from (select state, count(*) as n from base group by state) c),
      'items', coalesce((select jsonb_agg(x order by x.at desc) from (
        select b.id, b.number, b.shop_id, b.shop_name as shop, subscription_v2.invoice_item_name(b.id, b.kind, b.plan_name) as plan, b.kind, b.cycle, b.egp, b.provider as method,
               b.state as status, b.payer, b.payer_ref as ref, b.reject_reason as reason, b.resubmit_reason,
               b.submitted_at, b.settled_at, b.created_at, b.at,
               exists (select 1 from subscription_transfer_receipts r where r.invoice_id = b.id) as has_receipt,
               invoice_refunded(b.id) as refunded,
               (select pr.full_name from platform_audit_log a left join profiles pr on pr.id = a.actor
                 where a.target_table = 'invoices' and a.target_id = b.id::text and a.actor is not null
                   and a.after ->> 'status' is distinct from a.before ->> 'status'
                 order by a.at desc limit 1) as reviewer,
               (b.payer_ref is not null and exists (select 1 from invoices o where o.id <> b.id
                 and lower(o.payer_ref) = lower(b.payer_ref) and o.status in ('pending', 'paid'))) as same_ref_other
        from base b
        where p_status is null or b.state = p_status
        order by b.at desc limit lim) x), '[]'::jsonb)
    )
  );
end $$;

-- live version: 20261215171232_admin_free_days_shop_discount.sql; «stop» on an add-on takes its extra bookings back and never touches the plan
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
  if p_stop and inv.kind = 'quota_addon' then
    if done + p_egp < inv.egp then raise exception 'شيل الحجوزات الإضافية بيكون مع رجوع المبلغ كله.' using errcode = 'P0001'; end if;
    insert into subscription_v2.quota_credit_reversals (purchase_id, reason, reversed_by) values (inv.id, why, auth.uid())
      on conflict (purchase_id) do nothing;
  elsif p_stop then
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
      || case when p_stop and inv.kind = 'quota_addon' then ' الحجوزات الإضافية بتاعتها اتشالت.'
              when p_stop then ' المدة بتاعة الفاتورة دي وقفت.' else '' end);
  return jsonb_build_object('id', rf.id, 'egp', rf.egp, 'refunded', done + p_egp, 'left', inv.egp - done - p_egp);
end $$;
