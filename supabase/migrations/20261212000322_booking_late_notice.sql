-- Ehlaqly 2.0 decision 71: the customer tells the shop «هتأخر» on an accepted booking. One tap with the minutes
-- (5, 10, 15, 20, 30); at most 3 times per booking. The shop's owner and staff get a notification, the notice is
-- kept in the booking's messages, and the desk's queue shows it for two hours. Nothing moves: the shop decides.
-- shop_state copied from its live version (20261212000251_service_timer) with 'late_min' for staff.

alter table tickets add column if not exists late_minutes int check (late_minutes is null or late_minutes in (5, 10, 15, 20, 30));
alter table tickets add column if not exists late_at timestamptz;
alter table tickets add column if not exists late_count int not null default 0 check (late_count between 0 and 3);
grant select (late_minutes, late_at) on public.tickets to authenticated;

/** Customer: «هتأخر p_minutes دقيقة» on a booking the shop accepted. Returns how many notices are left. */
create or replace function booking_late(p_group uuid, p_minutes int) returns int
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); n int; used int; shop_ uuid; nm text; recipient uuid;
begin
  if p_minutes is null or p_minutes not in (5, 10, 15, 20, 30) then
    raise exception 'اختار هتتأخر قد إيه.' using errcode = 'P0001';
  end if;
  select count(*), max(late_count), (array_agg(shop_id))[1], (array_agg(name order by group_index))[1]
    into n, used, shop_, nm
    from tickets where group_id = p_group and customer_id = u and status in ('booked', 'queued', 'called');
  if n = 0 then raise exception 'الحجز ده مش متاح تبلّغ فيه بتأخير.' using errcode = 'P0001'; end if;
  if used >= 3 then
    raise exception 'بلّغت المحل 3 مرات. لو محتاج حاجة كلّمه على طول.' using errcode = 'P0001', hint = 'late_limit';
  end if;
  update tickets set late_minutes = p_minutes, late_at = now(), late_count = late_count + 1
    where group_id = p_group and customer_id = u and status in ('booked', 'queued', 'called');
  insert into booking_messages (group_id, sender, staff, body)
  values (p_group, u, false, 'هتأخر حوالي ' || p_minutes || ' دقيقة.');
  for recipient in
    select s.owner_id from shops s join profiles p on p.id = s.owner_id and p.deleted_at is null where s.id = shop_
    union select c.profile_id from chairs c join profiles p on p.id = c.profile_id and p.deleted_at is null where c.shop_id = shop_
  loop
    perform notify_user(recipient, shop_, 'bell', 'زبون هيتأخر',
      coalesce(nullif(trim(nm), ''), 'زبون') || ' هيتأخر حوالي ' || p_minutes || ' دقيقة.');
  end loop;
  return 3 - (used + 1);
end $$;

-- live version: 20261212000251_service_timer; the queue shows a recent «هتأخر» to staff
create or replace function shop_state(p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare staff boolean := is_shop_staff(p_shop) or is_admin(); res jsonb;
begin
  if not exists (select 1 from shops where id = p_shop and (is_verified or staff)) then return null; end if;
  select jsonb_build_object(
    'chairs', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'position', c.position, 'barber', c.barber_name, 'status', c.status, 'label', c.label, 'off_reason', c.off_reason, 'fixed_seat', c.fixed_seat,
        'seat', case when c.seat_day = (now() at time zone 'Africa/Cairo')::date then c.seat end,
        'ends_at', c.ends_at, 'grace_until', c.grace_until,
        'started_at', case when c.status = 'busy' then (select k.started_at from tickets k where k.id = c.ticket_id) end,
        'customer', case when staff and c.status in ('busy', 'waiting') then (select k.name from tickets k where k.id = c.ticket_id) end) order by c.position) from chairs c where c.shop_id = p_shop), '[]'),
    'queue', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'no', t.no, 'start_min', e.start_min, 'chair_id', e.chair_id, 'duration_min', t.duration_min,
        'mine', t.customer_id is not distinct from auth.uid() and auth.uid() is not null,
        'name', case when staff or t.customer_id = auth.uid() then t.name end,
        'services', case when staff or t.customer_id = auth.uid() then to_jsonb(t.services) end,
        'source', case when staff then t.source end,
        'checked_in', case when staff then t.checked_in end,
        'late_min', case when staff and t.late_at > now() - interval '2 hours' then t.late_minutes end) order by t.queue_pos)
      from tickets t join shop_estimate(p_shop) e on e.ticket_id = t.id), '[]'),
    'next_no', (select next_ticket_no from shops where id = p_shop)
  ) into res;
  return res;
end $$;

do $$
begin
  revoke all on function booking_late(uuid, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function booking_late(uuid, int) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function booking_late(uuid, int) to authenticated; end if;
end $$;
