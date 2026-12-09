-- Admin 2.0 §13 (owner, 2026-12-09): the payments review centre.
-- admin_payments_search: every plan payment (not only the last 50 settled) by status, dates and a search box
--   (shop, payer number, transfer reference, invoice number), with who reviewed it (from platform_audit_log,
--   which already records each staff change to invoices) and a warning when the same transfer reference
--   appears on another invoice. Counts per status for the filter chips. Read only; confirming and refusing
--   stay in admin_confirm_payment.
-- admin_pending_payments gains the same reference warning ('same_ref_other').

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
        select b.id, b.number, b.shop_id, b.shop_name as shop, b.plan_name as plan, b.cycle, b.egp, b.provider as method,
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

create or replace function admin_pending_payments() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop_id', s.id, 'shop', s.name, 'owner', pr.full_name,
                     'owner_phone', pr.phone, 'plan', p.name, 'cycle', i.cycle,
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

do $$ begin
  revoke all on function admin_payments_search(text, date, date, text, int), admin_pending_payments() from public, anon;
  grant execute on function admin_payments_search(text, date, date, text, int), admin_pending_payments() to authenticated;
end $$;
