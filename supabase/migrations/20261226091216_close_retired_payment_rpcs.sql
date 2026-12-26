-- security: functions no screen calls any more are closed to the browser (B-14, B-15, B-16; R19)
--
-- plan_checkout belonged to the online checkout retired with Paymob, but a signed-in owner could still call it. It skips
-- the rules plan_order checks: one month of a dearer plan moved the whole paid period to that plan, and it voided a
-- transfer already waiting for review. shop_billing showed the owner the team's private
-- note on a payment. join_qr (the printed QR queue, removed) let anyone with the public key put made-up people in an open
-- shop's queue and use up its monthly plan. The others were replaced or never got a screen.
-- The functions and all their data stay; only the right to call them from the browser goes.
do $$
declare f text;
begin
  foreach f in array array['plan_checkout(uuid,text,text,boolean,boolean,text)', 'plan_set_auto_renew(uuid,boolean,boolean)',
                           'plan_cancel_trial(uuid)', 'pay(uuid,text,integer,integer,text[],text)',
                           'shop_confirm_payment(uuid,text,integer)', 'shop_set_pay(uuid,text,text,boolean)',
                           'shop_billing(uuid)', 'join_qr(uuid,text,text,text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f); end if;
  end loop;
end $$;

-- One shop's closed renewal order kept its key, so the next hourly run failed for every shop: no plan-end reminders and
-- no saved downgrades. A renewal already ordered for this period is left alone.
create or replace function billing_tick() returns integer
language plpgsql
security definer
set search_path = public
as $$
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
    q := subscription_v2.shop_plan_quote(r.shop_id, r.plan, r.cycle);
    if q->>'egp' is null then continue; end if;
    insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, auto_renew, is_renewal, idempotency_key)
    values (r.shop_id, r.plan, r.cycle, (q->>'usd')::int, (q->>'egp_per_usd')::numeric, (q->>'rate_date')::timestamptz, (q->>'egp')::int,
            true, true, 'renew-' || r.shop_id || '-' || to_char(r.period_end, 'YYYYMMDD'))
    on conflict (idempotency_key) do nothing;
    if found then n := n + 1; end if;
  end loop;
  perform plan_end_reminders_tick();
  perform subscription_v2.transition_notices_tick(now());
  return n;
end $$;
