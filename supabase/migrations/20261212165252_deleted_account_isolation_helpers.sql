-- #356 follow-up: close remaining SQL helpers and read/write RPCs that bypassed
-- deleted/suspended session isolation (platform_role, is_shop_staff, is_shop_owner,
-- booking_chat_badges, shop_state). No existing rows or identities are modified.

-- live version: 20261212000262_custom_platform_roles.sql; also reject suspended admins.
create or replace function public.platform_role(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when r.role = 'custom' then 'custom:' || r.custom_role_id::text else coalesce(r.role, 'super_admin') end
  from profiles p left join platform_roles r on r.user_id = p.id
  where p.id = p_user and p.role = 'admin' and p.deleted_at is null and p.suspended_at is null
$$;

-- live version: 20261208000201_admin_delete_account.sql; require a live non-deleted/non-suspended session.
create or replace function public.is_shop_staff(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select session_alive() and (
    exists (select 1 from shops s where s.id = p_shop and s.owner_id = auth.uid() and s.deleted_at is null)
    or exists (select 1 from chairs c join shops s on s.id = c.shop_id
               where c.shop_id = p_shop and c.profile_id = auth.uid() and s.deleted_at is null)
  );
$$;

-- live version: 20261208000201_admin_delete_account.sql; require a live non-deleted/non-suspended session.
create or replace function public.is_shop_owner(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select session_alive() and (
    exists (select 1 from shops where id = p_shop and owner_id = auth.uid() and deleted_at is null) or is_admin()
  );
$$;

-- live version: 20261212000400_booking_reminders_chat_arrival.sql; refuse deleted/suspended/revoked sessions
-- before reading unread counts or mutating booking_message_reads.
create or replace function public.booking_chat_badges(p_groups uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb := '{}'::jsonb; g uuid; a record; newest bigint; seen bigint; unread int;
begin
  if auth.uid() is null then return res; end if;
  perform require_live_session();
  for g in select distinct x from unnest(p_groups[1:100]) x where x is not null loop
    select * into a from booking_chat_access(g, auth.uid());
    continue when not found or not a.chat_open;
    seen := coalesce((select last_seen from booking_message_reads where group_id = g and reader = auth.uid()), 0);
    select count(*), max(m.id) into unread, newest from booking_messages m
      where m.group_id = g and m.kind <> 'system' and m.staff <> a.staff and m.id > seen
        and safety_visible('booking', m.id::text, m.sender);
    res := res || jsonb_build_object(g::text, unread);
    if newest is not null then
      insert into booking_message_reads (group_id, reader, last_seen, last_delivered) values (g, auth.uid(), 0, newest)
      on conflict (group_id, reader) do update set last_delivered = greatest(booking_message_reads.last_delivered, excluded.last_delivered);
    end if;
  end loop;
  return res;
end $$;

-- live version: 20261212000400_booking_reminders_chat_arrival.sql; never expose staff or personal
-- queue details to a deleted, suspended, or revoked caller session.
create or replace function public.shop_state(p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  live boolean := auth.uid() is not null and session_alive();
  staff boolean := live and (is_shop_staff(p_shop) or is_admin());
  res jsonb;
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
        'mine', live and t.customer_id is not distinct from auth.uid(),
        'name', case when staff or (live and t.customer_id = auth.uid()) then t.name end,
        'services', case when staff or (live and t.customer_id = auth.uid()) then to_jsonb(t.services) end,
        'source', case when staff then t.source end,
        'checked_in', case when staff then t.checked_in end,
        'late_min', case when staff and t.late_at > now() - interval '2 hours' then t.late_minutes end,
        'arrival', case when staff and t.customer_id is not null then booking_arrival_state(t.group_id) end,
        'chat', case when staff and t.customer_id is not null and t.group_id is not null and booking_comms_on(p_shop, 'chat')
                      and booking_staff_ok(p_shop, t.group_id, auth.uid()) then t.group_id end) order by t.queue_pos)
      from tickets t join shop_estimate(p_shop) e on e.ticket_id = t.id), '[]'),
    'next_no', (select next_ticket_no from shops where id = p_shop)
  ) into res;
  return res;
end $$;
