-- L04-05: 20261212000122 stopped a payment e-mail after 20 tries. 20261212000235 was written from an older copy and
-- lost that limit, so a refused address was tried every 15 minutes for good. The body is the live one plus the limit.

CREATE OR REPLACE FUNCTION public.claim_subscription_payment_emails()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with candidates as (
    select id from subscription_payment_emails where sent_at is null and retry_at <= now() and attempts < 20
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
$function$;
