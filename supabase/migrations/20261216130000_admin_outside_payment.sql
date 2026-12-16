-- Phase 15 / Admin 3.0, A3.6 + A3.7: the team records a plan payment that reached احلقلي outside the app
-- (cash, bank transfer, Vodafone Cash, InstaPay). It renews the shop's own plan and nothing else.
-- Owner rules 2026-12-15: the full price or nothing. One invoice, one ledger entry, one audit trail, never twice.

alter table invoices drop constraint if exists invoices_provider_check;
alter table invoices add constraint invoices_provider_check
  check (provider in ('paymob', 'vodafone_cash', 'instapay', 'coupon', 'cash', 'bank'));

/** Payments admin: what this shop pays for a month or a year of its own plan today, and when that time would start. */
create function admin_outside_payment_quote(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare su subscriptions; st text;
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not exists (select 1 from shops where id = p_shop and deleted_at is null and main_shop_id is null) then
    raise exception 'المحل مش موجود.' using errcode = 'P0001';
  end if;
  su := effective_subscription(p_shop, now());
  if su.shop_id is null then raise exception 'المحل لسه ماعندوش اشتراك.' using errcode = 'P0001'; end if;
  st := sub_state(p_shop);
  return jsonb_build_object(
    'plan_name', (select name from plans where key = su.plan),
    'month', (plan_quote_for(p_shop, su.plan, 'month') ->> 'egp')::int,
    'year', (plan_quote_for(p_shop, su.plan, 'year') ->> 'egp')::int,
    -- the same start settle_invoice uses
    'starts_at', case when st in ('active', 'grace') and su.period_end is not null then greatest(now(), su.period_end)
                      when st = 'trial' and su.trial_ends_at is not null then greatest(now(), su.trial_ends_at) else now() end,
    'last_paid', (select jsonb_build_object('egp', i.egp, 'at', i.settled_at) from invoices i
                  where i.shop_id = p_shop and i.kind = 'plan' and i.status = 'paid' and i.egp > 0 order by i.settled_at desc limit 1));
end $$;

/** Payments admin (fresh MFA): record one outside payment. The same p_key returns the same invoice and changes nothing. */
create function admin_record_outside_payment(p_shop uuid, p_cycle text, p_method text, p_egp int, p_ref text, p_note text, p_key uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare su subscriptions; q jsonb; inv invoices; ref text := nullif(left(btrim(coalesce(p_ref, '')), 80), ''); k text := 'outside-' || p_key;
begin
  su := admin_money_shop(p_shop, p_note);   -- permission, reason, main shop only; locks the shop, so two clicks run one after the other
  if p_key is null then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  select * into inv from invoices where idempotency_key = k;
  if inv.id is not null then
    if inv.shop_id <> p_shop or inv.cycle is distinct from p_cycle or inv.provider is distinct from p_method or inv.egp is distinct from p_egp then
      raise exception 'الطلب ده اتسجل قبل كده ببيانات تانية. افتح الشاشة من جديد.' using errcode = 'P0001';
    end if;
    return jsonb_build_object('id', inv.id, 'number', inv.number, 'egp', inv.egp, 'period_start', inv.period_start, 'period_end', inv.period_end);
  end if;
  if p_cycle is null or p_cycle not in ('month', 'year') then raise exception 'اختار شهر ولا سنة.' using errcode = 'P0001'; end if;
  if p_method is null or p_method not in ('cash', 'bank', 'vodafone_cash', 'instapay') then
    raise exception 'اختار الفلوس وصلت إزاي.' using errcode = 'P0001';
  end if;
  if p_method <> 'cash' and ref is null then raise exception 'اكتب رقم العملية عشان الدفعة ما تتسجلش مرتين.' using errcode = 'P0001'; end if;
  if ref is not null and exists (select 1 from invoices where lower(payer_ref) = lower(ref) and status in ('pending', 'paid')) then
    raise exception 'رقم العملية ده متسجل على دفعة تانية.' using errcode = 'P0001', hint = 'duplicate_ref';
  end if;
  if su.next_plan_invoice is not null then
    raise exception 'فيه تغيير باقة مدفوع مستني الفترة الجاية. استنى لما يبدأ أو رجّع الفلوس الأول.' using errcode = 'P0001';
  end if;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null and kind <> 'quota_addon') then
    raise exception 'المحل ده ليه دفعة بتتراجع. راجعها الأول من «المدفوعات».' using errcode = 'P0001', hint = 'payment_waiting';
  end if;
  q := plan_quote_for(p_shop, su.plan, p_cycle);
  if coalesce((q ->> 'egp')::int, 0) <= 0 then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش.' using errcode = 'P0001'; end if;
  if p_egp is distinct from (q ->> 'egp')::int then
    raise exception 'المبلغ لازم يكون % جنيه بالظبط. مفيش دفع جزئي.', q ->> 'egp' using errcode = 'P0001', hint = 'amount_mismatch';
  end if;
  -- an order the owner opened and never paid would ask for the same money again
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending' and kind <> 'quota_addon';
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key,
                        shop_pct, payer_ref, admin_note)
  values (p_shop, su.plan, p_cycle, (q ->> 'usd')::int, (q ->> 'usd_full')::int, (q ->> 'discount_pct')::int, (q ->> 'egp_per_usd')::numeric,
          (q ->> 'rate_date')::timestamptz, p_egp, p_method, k, (q ->> 'shop_pct')::int, ref, btrim(p_note))
  returning * into inv;
  perform settle_invoice(inv.id, true, 'outside:' || p_key);   -- the period, the ledger entry, rewards and the owner's notice
  insert into subscription_payment_emails (invoice_id, event) values (inv.id, 'receipt') on conflict do nothing;
  select * into inv from invoices where id = inv.id;
  return jsonb_build_object('id', inv.id, 'number', inv.number, 'egp', inv.egp, 'period_start', inv.period_start, 'period_end', inv.period_end);
end $$;
revoke all on function admin_outside_payment_quote(uuid), admin_record_outside_payment(uuid, text, text, int, text, text, uuid) from public, anon;
grant execute on function admin_outside_payment_quote(uuid), admin_record_outside_payment(uuid, text, text, int, text, text, uuid) to authenticated;

-- live version: 20261216120000_subscription_v2_addon_screens.sql; lists cash and bank payments too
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
      where i.provider in ('vodafone_cash', 'instapay', 'cash', 'bank')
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

-- live version: 20261212000326_manual_payment_review.sql; this month's confirmed payments count cash and bank too
create or replace function admin_payment_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m timestamptz := date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo';
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'waiting', (select count(*) from invoices where status = 'pending' and submitted_at is not null and provider in ('vodafone_cash', 'instapay')),
    'new_today', (select count(*) from invoices where status = 'pending' and submitted_at >= now() - interval '24 hours'
                    and provider in ('vodafone_cash', 'instapay')),
    'resubmit', (select count(*) from invoices where status = 'pending' and submitted_at is null and resubmit_reason is not null),
    'temp_active', (select count(*) from subscriptions where temp_until > now()),
    'temp_ending', (select count(*) from subscriptions where temp_until > now() and temp_until < now() + interval '48 hours'),
    'paid_month', (select count(*) from invoices where status = 'paid' and settled_at >= m and provider in ('vodafone_cash', 'instapay', 'cash', 'bank')),
    'paid_month_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid' and settled_at >= m
                         and provider in ('vodafone_cash', 'instapay', 'cash', 'bank')),
    'refused_month', (select count(*) from invoices where status = 'failed' and settled_at >= m and provider in ('vodafone_cash', 'instapay')));
end $$;
