-- Plan end reminders (master plan R19.6): the shop owner gets a notification 7, 3 and 1 days before the free
-- month or the paid period ends. Each reminder is sent once per end date (subscription_reminders); a reminder
-- that is late (the cron was off, the shop paid late) sends only the nearest one, never several at once.
-- A shop whose next period is already ordered and sent for review gets none.

create table if not exists subscription_reminders (
  shop_id uuid not null references shops (id) on delete cascade,
  ends_at timestamptz not null,
  days int not null check (days in (7, 3, 1)),
  sent_at timestamptz not null default now(),
  primary key (shop_id, ends_at, days)
);
alter table subscription_reminders enable row level security;   -- internal: no policies, no grants
revoke all on subscription_reminders from public, anon, authenticated;

create or replace function plan_end_reminders_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; stage int; n int := 0;
begin
  for r in
    select s.shop_id, sh.owner_id,
           case when s.status = 'trial' then s.trial_ends_at else s.period_end end as ends_at,
           s.status
    from subscriptions s join shops sh on sh.id = s.shop_id
    where sh.deleted_at is null
      and ((s.status = 'trial' and s.trial_ends_at between now() and now() + interval '7 days')
        or (s.status = 'active' and s.period_end between now() and now() + interval '7 days'))
      and not exists (select 1 from invoices i where i.shop_id = s.shop_id and i.status = 'pending' and i.submitted_at is not null)
  loop
    stage := case when r.ends_at <= now() + interval '1 day' then 1 when r.ends_at <= now() + interval '3 days' then 3 else 7 end;
    if exists (select 1 from subscription_reminders where shop_id = r.shop_id and ends_at = r.ends_at and days <= stage) then continue; end if;
    insert into subscription_reminders (shop_id, ends_at, days)
      select r.shop_id, r.ends_at, d from unnest(array[7, 3, 1]) d where d >= stage
      on conflict do nothing;
    perform notify_user(r.owner_id, r.shop_id, 'warn',
      case when r.status = 'trial' then 'الشهر المجاني قرب يخلص' else 'الاشتراك قرب يخلص' end,
      case stage when 1 then 'فاضل يوم واحد. جدّد من «الاشتراك» عشان المحل يفضل ظاهر للزباين.'
                 when 3 then 'فاضل ٣ أيام. جدّد من «الاشتراك» عشان المحل يفضل ظاهر للزباين.'
                 else 'فاضل ٧ أيام. تقدر تجدّد من دلوقتي من «الاشتراك».' end);
    n := n + 1;
  end loop;
  return n;
end $$;

-- live version: 20261116000000_billing; also sends the plan end reminders (it runs every hour)
create or replace function billing_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; q jsonb;
begin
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

do $$
begin
  revoke all on function plan_end_reminders_tick() from public, anon, authenticated;
  revoke all on function billing_tick() from public, anon, authenticated;
end $$;
