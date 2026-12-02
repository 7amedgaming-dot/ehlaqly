-- Phase 03 of the owner's master plan: the barber home.
--   R7.3 debts on the home numbers: what customers owe on credit invoices at the end of the period.
--   R7.4 «حجز جديد» from the desk: a booking the shop takes by phone or at the counter, now or at a time.
--        Manual bookings never count on the plan (R10.16), so neither it nor a walk-in calls take_tickets.
--   R7.5 each person orders their own home cards (hiding was already there).

-- ============================================================ R7.3 debts
-- live version: 20261212000144_barber_home_numbers.sql; adds «debts»
create or replace function home_card_keys() returns text[] language sql immutable as $$
  select array['sales', 'services', 'products', 'drinks', 'customers', 'cash', 'debts', 'expenses', 'profit']
$$;

-- live version: 20261212000144_barber_home_numbers.sql; adds «debts»: credit invoices still unpaid at the period's end
create or replace function home_period_numbers(p_shop uuid, p_from date, p_to date, p_owner boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  with inv as (
    select r.total, r.pay_method, r.items from receipts r
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
  ), lines as (
    select line_kind(l) as kind, line_total(l) as amount from inv, jsonb_array_elements(inv.items) l
  ), costs as (
    select (select coalesce(sum(amount), 0) from shop_expenses
             where shop_id = p_shop and voided_at is null and day between p_from and p_to)
         + (select coalesce(sum(amount), 0) from acc_staff_moves
             where shop_id = p_shop and voided_at is null and kind in ('advance', 'payout')
               and (created_at at time zone 'Africa/Cairo')::date between p_from and p_to)
         + (select coalesce(sum(total), 0) from acc_purchases
             where shop_id = p_shop and voided_at is null and day between p_from and p_to) as amount
  )
  select jsonb_build_object(
    'sales', (select coalesce(sum(total), 0) from inv),
    'invoices', (select count(*) from inv),
    'services', (select coalesce(sum(amount), 0) from lines where kind = 'service'),
    'products', (select coalesce(sum(amount), 0) from lines where kind = 'product'),
    'drinks', (select coalesce(sum(amount), 0) from lines where kind = 'drink'),
    'cash', (select coalesce(sum(total), 0) from inv where pay_method = 'cash'),
    'customers', (select count(*) from inv)
               + (select count(*) from tickets t where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
                    and (t.finished_at at time zone 'Africa/Cairo')::date between p_from and p_to
                    and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)),
    'debts', (select coalesce(sum(r.total), 0) from receipts r
              where r.shop_id = p_shop and r.pay_method = 'credit' and r.voided_at is null
                and (r.created_at at time zone 'Africa/Cairo')::date <= p_to
                and (r.credit_paid_at is null or (r.credit_paid_at at time zone 'Africa/Cairo')::date > p_to)),
    'expenses', case when p_owner then (select amount from costs) end,
    'profit', case when p_owner then (select coalesce(sum(total), 0) from inv) - (select amount from costs) end)
$$;

-- ============================================================ R7.5 each person's card order
alter table shop_home_prefs add column if not exists card_order text[] not null default '{}';

/** Staff: my own order of the home cards (unknown or repeated keys are refused). */
create or replace function shop_home_cards_order_set(p_shop uuid, p_order text[]) returns text[]
language plpgsql security definer set search_path = public as $$
declare k text; clean text[] := '{}';
begin
  perform require_staff(p_shop);
  if cardinality(coalesce(p_order, '{}')) > 20 then raise exception 'الكارت ده مش موجود.' using errcode = 'P0001'; end if;
  foreach k in array coalesce(p_order, '{}') loop
    if not (k = any (home_card_keys())) then raise exception 'الكارت ده مش موجود.' using errcode = 'P0001'; end if;
    if not (k = any (clean)) then clean := clean || k; end if;
  end loop;
  insert into shop_home_prefs (shop_id, profile_id, card_order, updated_at) values (p_shop, auth.uid(), clean, now())
  on conflict (shop_id, profile_id) do update set card_order = excluded.card_order, updated_at = now();
  return clean;
end $$;

-- live version: 20261212000212_plan_grace_and_temporary_activation.sql; adds my card order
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
  select * into su from subscriptions where shop_id = p_shop;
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

-- ============================================================ R7.4 «حجز جديد» and walk-ins off the plan count
-- live version: 20261116000000_billing.sql; no take_tickets: a walk-in is manual, it never counts on the plan (R10.16)
create or replace function shop_add_walk_in(p_shop uuid, p_services text[], p_pref_chair uuid default null, p_name text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare s shops; k text; dur int := 0; price int := 0; t tickets; no_ int;
begin
  perform require_staff(p_shop);
  s := lock_shop(p_shop);
  if p_services is null or cardinality(p_services) = 0 then raise exception 'اختار خدمة.' using errcode = 'P0001'; end if;
  foreach k in array p_services loop
    if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    dur := dur + (select duration_min from service_catalog where key = k);
    price := price + svc_price(s, k);
  end loop;
  update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
  insert into tickets (shop_id, no, name, source, services, duration_min, price, preferred_chair_id, queue_pos, checked_in)
  values (p_shop, no_, coalesce(nullif(trim(p_name), ''), 'زبون'), 'walk_in', p_services, dur, price, p_pref_chair,
          (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), true)
  returning * into t;
  perform settle_shop(p_shop, now());
  return t.id;
end $$;

/**
 * Staff: «حجز جديد» (R7.4). A customer called or stopped by: now (joins the queue, not here yet) or at a half-hour
 * slot (booked; joins the queue 15 minutes before, like an app booking). Never counts on the plan (R10.16).
 * A slot is refused when every chair already holds it (hint slot_full). Returns the ticket.
 */
create or replace function shop_desk_book(p_shop uuid, p_name text, p_phone text, p_services text[],
                                          p_at timestamptz default null, p_pref_chair uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s shops; k text; dur int := 0; price int := 0; t tickets; no_ int; slot timestamptz; cap int;
        nm text := nullif(trim(coalesce(p_name, '')), ''); ph text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
begin
  perform require_staff(p_shop);
  perform require_feature(p_shop, 'queue');
  s := lock_shop(p_shop);
  if nm is null then raise exception 'اكتب اسم الزبون.' using errcode = 'P0001'; end if;
  if length(nm) > 60 then raise exception 'الاسم طويل.' using errcode = 'P0001'; end if;
  if ph is not null and ph !~ '^(01[0125][0-9]{8}|\+[0-9]{8,15})$' then raise exception 'رقم الموبايل مش مظبوط.' using errcode = 'P0001'; end if;
  if p_services is null or cardinality(p_services) = 0 then raise exception 'اختار خدمة.' using errcode = 'P0001'; end if;
  foreach k in array p_services loop
    if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    dur := dur + (select duration_min from service_catalog where key = k);
    price := price + svc_price(s, k);
  end loop;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الكرسي ده مش في المحل.' using errcode = 'P0001';
  end if;

  if p_at is null then
    update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
    insert into tickets (shop_id, no, name, phone, source, services, duration_min, price, preferred_chair_id, queue_pos, checked_in, responded_at)
    values (p_shop, no_, nm, ph, 'walk_in', p_services, dur, price, p_pref_chair,
            (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), false, now())
    returning * into t;
    perform settle_shop(p_shop, now());
  else
    slot := slot_of(p_at);
    if slot < now() then raise exception 'الميعاد ده فات.' using errcode = 'P0001'; end if;
    if slot > now() + interval '60 days' then raise exception 'الميعاد بعيد أوي.' using errcode = 'P0001'; end if;
    select greatest(count(*), 1)::int into cap from chairs where shop_id = p_shop;
    if slot_taken(p_shop, slot) >= cap then
      raise exception 'الميعاد ده اتملى. اختار ميعاد تاني.' using errcode = 'P0001', hint = 'slot_full';
    end if;
    insert into tickets (shop_id, group_id, group_index, group_size, no, name, phone, source, services, duration_min, price,
                         preferred_chair_id, queue_pos, checked_in, status, requested_at, responded_at, scheduled_at)
    values (p_shop, gen_random_uuid(), 1, 1, null, nm, ph, 'walk_in', p_services, dur, price, p_pref_chair, null, false,
            'booked', now(), now(), slot)
    returning * into t;
  end if;
  return jsonb_build_object('id', t.id, 'no', t.no, 'status', t.status, 'scheduled_at', t.scheduled_at);
end $$;

do $$
begin
  grant execute on function shop_desk_book(uuid, text, text, text[], timestamptz, uuid) to authenticated;
  grant execute on function shop_home_cards_order_set(uuid, text[]) to authenticated;
end $$;
