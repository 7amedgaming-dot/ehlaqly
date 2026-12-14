-- Subscription V2: owner decision 2026-12-14. The monthly booking quota resets
-- on the subscription anniversary day (Cairo date), not on the calendar month.
-- Annual plans reset monthly on the same day. Gate stays OFF; the legacy path
-- (shop_usage by calendar month_key) is unchanged for current subscribers.

-- Re-keying is only safe while nothing was ever recorded (no grant writer and
-- the gate has never been on). Refuse instead of guessing a mapping.
do $$
begin
  if exists(select 1 from subscription_v2.quota_credit_grants)
     or exists(select 1 from subscription_v2.quota_alerts) then
    raise exception 'V2 quota rows exist; re-keying them needs an explicit mapping';
  end if;
end $$;

-- Day a of month m, clamped to the month's last day (subscribed on the 31st:
-- the cycle starts on Feb 28/29, Apr 30, ...).
create function subscription_v2.cycle_day(p_month date, p_day int)
returns date language sql immutable security invoker set search_path=pg_catalog as $$
  select date_trunc('month',p_month)::date
    + (least(p_day, extract(day from date_trunc('month',p_month) + interval '1 month - 1 day')::int) - 1)
$$;

-- The anniversary comes from the paid period in force (its start), else the
-- subscription's current period end or trial end, else the shop's creation.
-- A new paid period (upgrade or renewal on another day) moves the anniversary,
-- which starts a fresh cycle on its first day.
create function subscription_v2.quota_anchor(p_shop uuid,p_at timestamptz)
returns timestamptz language sql stable security invoker set search_path=pg_catalog as $$
  select coalesce(
    (select x.valid_from from subscription_v2.paid_periods x
       join public.invoices i on i.id=x.invoice_id and i.status='paid'
      where x.shop_id=p_shop and x.valid_from<=p_at and p_at<x.valid_until
      order by x.valid_from desc,x.settled_at desc,x.invoice_id desc limit 1),
    (select coalesce(s.period_end,s.trial_ends_at) from public.subscriptions s where s.shop_id=p_shop),
    (select h.created_at from public.shops h where h.id=p_shop))
$$;

-- Cairo date on which the cycle containing p_at started.
create function subscription_v2.quota_cycle_start(p_shop uuid,p_at timestamptz)
returns date language plpgsql stable security invoker set search_path=pg_catalog as $$
declare d date:=(p_at at time zone 'Africa/Cairo')::date;
  a int:=extract(day from subscription_v2.quota_anchor(p_shop,p_at) at time zone 'Africa/Cairo')::int;
  c date;
begin
  if a is null then return date_trunc('month',d)::date; end if;
  c:=subscription_v2.cycle_day(d,a);
  if c>d then c:=subscription_v2.cycle_day((date_trunc('month',d)-interval '1 month')::date,a); end if;
  return c;
end $$;

-- V2 counter per anniversary cycle. shop_usage stays the calendar-month report
-- counter that current screens read; V2 keeps it in step in the same transaction.
create table subscription_v2.quota_usage (
  shop_id uuid not null references public.shops(id) on delete cascade,
  cycle_start date not null,
  tickets int not null default 0 check(tickets>=0),
  primary key(shop_id,cycle_start)
);
alter table subscription_v2.quota_usage enable row level security;
revoke all on subscription_v2.quota_usage from public,anon,authenticated,service_role;

-- Extras and alerts belong to one cycle; extras expire when it ends.
alter table subscription_v2.quota_credit_grants drop column quota_month;
alter table subscription_v2.quota_credit_grants add column cycle_start date not null;
create index quota_credit_grants_shop_cycle on subscription_v2.quota_credit_grants(shop_id,cycle_start);
alter table subscription_v2.quota_alerts drop column quota_month;
alter table subscription_v2.quota_alerts add column cycle_start date not null;
alter table subscription_v2.quota_alerts add primary key(shop_id,cycle_start,threshold);

create or replace function subscription_v2.quota_capacity(p_shop uuid,p_at timestamptz)
returns bigint language sql stable security invoker set search_path=pg_catalog as $$
  select case when b.lim is null then null when b.lim<=0 then 0::bigint
    else b.lim::bigint + coalesce((select sum(g.quantity) from subscription_v2.quota_credit_grants g
      where g.shop_id=p_shop and g.cycle_start=subscription_v2.quota_cycle_start(p_shop,p_at)),0) end
  from (select public.ticket_limit(p_shop,p_at) as lim) b
$$;
create or replace function subscription_v2.quota_available(p_shop uuid,p_n int,p_at timestamptz)
returns boolean language sql stable security invoker set search_path=pg_catalog as $$
  select p_n>0 and (c.cap is null or
    coalesce((select tickets from subscription_v2.quota_usage
      where shop_id=p_shop and cycle_start=subscription_v2.quota_cycle_start(p_shop,p_at)),0)::bigint+p_n<=c.cap)
  from (select subscription_v2.quota_capacity(p_shop,p_at) as cap)c
$$;

-- All members of a group consume in one transaction, or none do. Alerts are
-- once per shop/cycle/threshold; crossing several at once sends the highest.
create or replace function subscription_v2.take_quota(p_shop uuid,p_n int,p_at timestamptz)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare cap bigint; used int; next_used bigint; cs date:=subscription_v2.quota_cycle_start(p_shop,p_at);
  mk text:=public.month_key(p_at); crossed int; owner_ uuid;
begin
  if p_n<1 then return null; end if;
  insert into subscription_v2.quota_usage(shop_id,cycle_start,tickets) values(p_shop,cs,0)
    on conflict(shop_id,cycle_start) do nothing;
  select tickets into used from subscription_v2.quota_usage where shop_id=p_shop and cycle_start=cs for update;
  cap:=subscription_v2.quota_capacity(p_shop,p_at);
  next_used:=used::bigint+p_n;
  if cap is not null and next_used>cap then
    return 'رصيد حجوزات باقتك خلص أو مش كفاية للطلب. زوّد الرصيد أو رقّي الباقة من الاشتراك.';
  end if;
  if next_used>2147483647 then return 'رصيد حجوزات باقتك خلص.'; end if;
  update subscription_v2.quota_usage set tickets=next_used::int where shop_id=p_shop and cycle_start=cs;
  insert into public.shop_usage(shop_id,month,tickets) values(p_shop,mk,p_n)
    on conflict(shop_id,month) do update set tickets=public.shop_usage.tickets+excluded.tickets;
  if cap is not null and cap>0 then
    with added as (
      insert into subscription_v2.quota_alerts(shop_id,cycle_start,threshold)
      select p_shop,cs,t from unnest(array[70,90,100]) t
      where used::numeric*100<cap::numeric*t and next_used::numeric*100>=cap::numeric*t
      on conflict do nothing returning threshold
    ) select max(threshold) into crossed from added;
    if crossed is not null then
      select owner_id into owner_ from public.shops where id=p_shop;
      perform public.notify_user(owner_,p_shop,case when crossed>=90 then 'warn' else 'info' end,
        case crossed when 100 then 'رصيد حجوزاتك خلص' when 90 then 'حجوزات باقتك قربت تخلص' else 'استهلاك حجوزات باقتك' end,
        format('استخدمت %s من %s حجز من يوم %s. الرصيد يتجدد يوم %s.',next_used,cap,
          to_char(cs,'DD/MM'),to_char(subscription_v2.cycle_day((cs+interval '1 month')::date,
            extract(day from subscription_v2.quota_anchor(p_shop,p_at) at time zone 'Africa/Cairo')::int),'DD/MM')));
    end if;
  end if;
  return null;
end $$;

revoke all on function subscription_v2.cycle_day(date,int),
  subscription_v2.quota_anchor(uuid,timestamptz),
  subscription_v2.quota_cycle_start(uuid,timestamptz),
  subscription_v2.quota_capacity(uuid,timestamptz),
  subscription_v2.quota_available(uuid,int,timestamptz),
  subscription_v2.take_quota(uuid,int,timestamptz) from public,anon,authenticated,service_role;
