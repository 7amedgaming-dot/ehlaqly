-- Booking reminders, live chat and customer arrival (owner's brief «Booking Reminders, Live Chat & Customer Arrival System»).
-- Extends the booking chat (20261212000117), the late notice (20261212000322) and push (notify_user → notifications →
-- /api/push/flush). Nothing is dropped except booking_chat_send(uuid, text), replaced by a wider version.
--
--   * booking_reminders: one row per reminder (customer / staff × each offset, default 30 and 15 minutes), stored in UTC
--     with an idempotency key; a ticket trigger schedules, reschedules and cancels them; pg_cron sends them every minute
--     (booking_reminders_tick). Never for done, rejected or cancelled bookings, or for times already past.
--   * Chat: only a confirmed booking opens it; sending closes at once on cancel and chat_hours (24) after it is done;
--     the history stays readable. Images (private bucket «booking-chat», uploaded through /api/booking-chat/image),
--     the shop location as a Google Maps directions link, sent / delivered / read, retry-safe client ids, system
--     messages once per event, pushes only when the other side is not looking at the chat.
--   * Arrival status (on the way / arrived; «late» comes from the late notice) separate from the ticket status. It never
--     starts the service or moves the queue.
--   * Late notice for both sides, any value from 1 to 120 minutes.
--   * System plan: no chat and no reminders. A plain barber only reaches the bookings of their own chair.
--   * Admin: switches, offsets, texts, quick replies, chat window, stats, the reminder log with a safe retry; every look
--     at reported content is written to platform_audit_log.

-- ============================================================ settings
/** Defaults for app_settings.booking_comms; the saved value is laid over them key by key. */
create or replace function booking_comms_defaults() returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'chat', true, 'reminders', true, 'offsets', jsonb_build_array(30, 15), 'chat_hours', 24,
    'texts', jsonb_build_object(
      'c1_title', 'معاد حلاقتك قرب 💈',
      'c1_body', 'فاضل نص ساعة على معاد حلاقتك في محل {shop}، جهز نفسك!',
      'c2_title', 'جاهز للحلاقة؟ ✂️',
      'c2_body', 'فاضل ربع ساعة على معادك، اتحرك دلوقتي ومتنساش توصل في الوقت المحدد.',
      'b1_title', 'عندك حجز قريب 💈',
      'b1_body', 'الزبون {name} معاد حجزه بعد نص ساعة، جهز نفسك لاستقباله.',
      'b2_title', 'استعد لاستقبال زبونك ✂️',
      'b2_body', 'فاضل ربع ساعة على معاد {name}، حجز رقم {no}. {move}',
      'b2_move', 'الزبون المفروض يكون اتحرك دلوقتي، استعد لاستقباله!',
      'b2_move_on_way', 'الزبون اتحرك وفي الطريق ليك',
      'on_way_title', 'زبونك في الطريق 🚶',
      'on_way_body', '{name} · حجز رقم {no}',
      'arrived_title', 'زبونك وصل 📍',
      'arrived_body', '{name} · حجز رقم {no}',
      'chat_customer_title', 'رسالة جديدة من {shop} 💈',
      'chat_staff_title', 'رسالة جديدة من {name} 💬'),
    'quick_customer', jsonb_build_array('تمام، شكرًا', 'ممكن أغيّر الميعاد؟', 'فيه مكان أركن فيه؟', 'هوصل في الميعاد'),
    'quick_barber', jsonb_build_array('أهلًا بيك، مستنينك', 'الكرسي جاهز', 'ممكن تيجي بدري شوية؟', 'تمام، شكرًا'))
$$;

/** The live settings: the defaults with the saved value on top (texts merged key by key). */
create or replace function booking_comms() returns jsonb
language sql stable security definer set search_path = public as $$
  select d || v || jsonb_build_object('texts', (d -> 'texts') || coalesce(v -> 'texts', '{}'::jsonb))
  from booking_comms_defaults() d,
       coalesce((select value from app_settings where key = 'booking_comms'), '{}'::jsonb) v
$$;

/** Chat / reminders / arrival for this shop: the admin switch, and never on the System plan (internal desk only). */
create or replace function booking_comms_on(p_shop uuid, p_what text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((booking_comms() ->> p_what)::boolean, true) and coalesce((shop_plan(p_shop)).key, 'start') <> 'system'
$$;

/** A notification text with {shop}, {name}, {no}, {move} filled in. */
create or replace function booking_text(p_key text, p_vars jsonb) returns text
language plpgsql stable security definer set search_path = public as $$
declare t text := coalesce(booking_comms() -> 'texts' ->> p_key, ''); k text; v text;
begin
  for k, v in select key, value from jsonb_each_text(coalesce(p_vars, '{}'::jsonb)) loop
    t := replace(t, '{' || k || '}', coalesce(v, ''));
  end loop;
  return trim(t);
end $$;

/** «9:30 م» in Cairo time. */
create or replace function booking_clock(p_at timestamptz) returns text
language sql stable as $$
  select to_char(p_at at time zone 'Africa/Cairo', 'FMHH12:MI') ||
         case when extract(hour from p_at at time zone 'Africa/Cairo') < 12 then ' ص' else ' م' end
$$;

-- ============================================================ columns and tables
alter table booking_messages alter column sender drop not null;
alter table booking_messages add column if not exists kind text not null default 'text';
alter table booking_messages add column if not exists image_path text;
alter table booking_messages add column if not exists client_id uuid;
alter table booking_messages add column if not exists event text;
alter table booking_messages drop constraint if exists booking_messages_kind_check;
alter table booking_messages add constraint booking_messages_kind_check check (
  kind in ('text', 'image', 'location', 'system')
  and (kind = 'system') = (sender is null)
  and (kind = 'image') = (image_path is not null));
create unique index if not exists booking_messages_client on booking_messages (sender, client_id) where client_id is not null;
create unique index if not exists booking_messages_event on booking_messages (group_id, event) where event is not null;

alter table booking_message_reads add column if not exists last_delivered bigint not null default 0;
alter table booking_message_reads add column if not exists viewing_until timestamptz;

alter table tickets add column if not exists confirmed_at timestamptz;
alter table tickets add column if not exists arrival text check (arrival is null or arrival in ('on_way', 'arrived'));
alter table tickets add column if not exists arrival_at timestamptz;
alter table tickets add column if not exists staff_late_minutes int check (staff_late_minutes is null or staff_late_minutes between 1 and 120);
alter table tickets add column if not exists staff_late_at timestamptz;
alter table tickets add column if not exists staff_late_count int not null default 0 check (staff_late_count between 0 and 3);
alter table tickets drop constraint if exists tickets_late_minutes_check;
alter table tickets add constraint tickets_late_minutes_check check (late_minutes is null or late_minutes between 1 and 120);
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select (confirmed_at, arrival, arrival_at, staff_late_minutes, staff_late_at) on public.tickets to authenticated;
  end if;
end $$;

-- where tapping a push goes (the ticket, the desk); null = the old rule in /api/push/flush
alter table notifications add column if not exists url text;
alter table notifications drop constraint if exists notifications_url_check;
alter table notifications add constraint notifications_url_check check (url is null or url ~ '^/[A-Za-z0-9/_?=&.%-]{0,200}$');

create table if not exists booking_reminders (
  id bigint generated always as identity primary key,
  group_id uuid not null,
  shop_id uuid not null references shops (id) on delete cascade,
  audience text not null check (audience in ('customer', 'staff')),
  step smallint not null check (step in (1, 2)),
  offset_min int not null check (offset_min between 5 and 180),
  slot_at timestamptz not null,
  due_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'cancelled', 'failed')),
  reason text,
  attempts int not null default 0,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  idem_key text not null unique
);
create index if not exists booking_reminders_due on booking_reminders (due_at) where status = 'scheduled';
create index if not exists booking_reminders_group on booking_reminders (group_id);
create index if not exists booking_reminders_shop on booking_reminders (shop_id);
create index if not exists booking_reminders_log on booking_reminders (status, due_at desc, id desc);
alter table booking_reminders enable row level security;   -- no policies: read through the admin RPCs

-- one row per booking, bumped on every change the chat shows; the browser listens to it through Realtime (RLS:
-- only the two sides), then asks booking_chat_list for the content. No message text ever goes through Realtime.
create table if not exists booking_chat_events (
  group_id uuid primary key,
  rev bigint not null default 1,
  at timestamptz not null default now()
);
alter table booking_chat_events enable row level security;

-- ============================================================ who may talk
/**
 * Staff side of a booking for p_user: the owner, or a team member whose role has 'queue'. A plain barber only
 * reaches a booking with no chair chosen or one on their own chair (worker scope).
 */
create or replace function booking_staff_ok(p_shop uuid, p_group uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_user is not null and (
    exists (select 1 from shops s where s.id = p_shop and s.owner_id = p_user and s.deleted_at is null)
    or exists (select 1 from chairs c join shops s on s.id = c.shop_id and s.deleted_at is null
      where c.shop_id = p_shop and c.profile_id = p_user
        and 'queue' = any (shop_role_perms(case when c.role = 'custom' then 'custom:' || c.custom_role_id::text else c.role end))
        and (c.role <> 'barber'
          or not exists (select 1 from tickets t where t.group_id = p_group and (t.preferred_chair_id is not null or t.chair_id is not null))
          or exists (select 1 from tickets t where t.group_id = p_group and c.id in (t.preferred_chair_id, t.chair_id)))))
$$;

/** Everyone on the shop side who should hear about this booking. */
create or replace function booking_staff_recipients(p_group uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with g as (select shop_id from tickets where group_id = p_group limit 1)
  select distinct x.u from (
    select s.owner_id as u from shops s join g on g.shop_id = s.id
    union select c.profile_id from chairs c join g on g.shop_id = c.shop_id where c.profile_id is not null) x
  join profiles p on p.id = x.u and p.deleted_at is null
  where booking_staff_ok((select shop_id from g), p_group, x.u)
$$;

-- live version: 20261212000117_booking_calls_chat; a confirmed booking only, the worker scope, the admin switch, the
-- System plan off, and the chat window from the settings. A row means «may read the history»; chat_open = may send.
create or replace function booking_chat_access(p_group uuid, p_user uuid)
returns table(shop_id uuid, customer_id uuid, staff boolean, chat_open boolean)
language sql stable security definer set search_path = public as $$
  select t.shop_id, t.customer_id, t.customer_id <> p_user,
    booking_comms_on(t.shop_id, 'chat') and (select
        bool_or(x.status in ('booked', 'queued', 'called', 'serving'))
        or (not bool_or(x.status in ('requested', 'booked', 'queued', 'called', 'serving'))
            and coalesce(max(coalesce(x.chat_closed_at, x.finished_at)) filter (where x.status in ('done', 'paid'))
                > now() - make_interval(hours => coalesce((booking_comms() ->> 'chat_hours')::int, 24)), false))
       from tickets x where x.group_id = t.group_id and x.shop_id = t.shop_id and x.customer_id = t.customer_id)
  from tickets t join shops s on s.id = t.shop_id and s.deleted_at is null
  join profiles p on p.id = p_user and p.deleted_at is null
  where t.group_id = p_group and t.customer_id is not null
    and (t.customer_id = p_user or booking_staff_ok(t.shop_id, p_group, p_user))
    and (exists (select 1 from tickets y where y.group_id = p_group
                   and (y.confirmed_at is not null or y.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')))
         or exists (select 1 from booking_messages m where m.group_id = p_group))
  order by t.group_index nulls last limit 1
$$;

/** For the Realtime policy: am I one of the two sides of this booking? */
create or replace function booking_chat_member(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from booking_chat_access(p_group, auth.uid()))
$$;
drop policy if exists booking_chat_events_member on booking_chat_events;
create policy booking_chat_events_member on booking_chat_events for select to authenticated using (booking_chat_member(group_id));

-- ============================================================ internal helpers
create or replace function booking_chat_bump(p_group uuid) returns void
language sql security definer set search_path = public as $$
  insert into booking_chat_events (group_id) values (p_group)
  on conflict (group_id) do update set rev = booking_chat_events.rev + 1, at = now()
$$;

/** A system line in the booking's chat, once per event (unique on group_id + event). True when it was new. */
create or replace function booking_system_message(p_group uuid, p_event text, p_body text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into booking_messages (group_id, sender, staff, body, kind, event)
  values (p_group, null, false, p_body, 'system', p_event)
  on conflict (group_id, event) where event is not null do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

/**
 * A push with where it opens. p_topic is the switch in Settings (null = always). Chat pushes (p_chat) skip a person
 * who is looking at the chat right now, fold into one still waiting to go out, and hide the text when the person
 * turned off «chat_preview». True when a notification was written.
 */
create or replace function booking_notify(p_user uuid, p_shop uuid, p_kind text, p_topic text, p_title text, p_body text,
                                          p_url text, p_group uuid default null, p_chat boolean default false) returns boolean
language plpgsql security definer set search_path = public as $$
declare prefs jsonb;
begin
  if p_user is null or not exists (select 1 from profiles where id = p_user and deleted_at is null) then return false; end if;
  select us.prefs into prefs from user_settings us where us.user_id = p_user;
  if p_topic is not null and (prefs -> 'notify' ->> p_topic) = 'false' then return false; end if;
  if p_chat then
    if exists (select 1 from booking_message_reads r where r.group_id = p_group and r.reader = p_user and r.viewing_until > now()) then
      return false;
    end if;
    if exists (select 1 from notifications n where n.user_id = p_user and n.url = p_url and n.sent_at is null
               and n.created_at > now() - interval '2 minutes') then
      return false;
    end if;
    if (prefs -> 'notify' ->> 'chat_preview') = 'false' then p_body := 'افتح الرسايل عشان تشوفها.'; end if;
  end if;
  insert into notifications (user_id, shop_id, kind, title, body, url)
  values (p_user, p_shop, p_kind, left(p_title, 120), left(p_body, 300), p_url);
  return true;
end $$;

/** The customer's arrival as the desk shows it: arrived > late (a recent late notice after «on the way») > on the way. */
create or replace function booking_arrival_state(p_group uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when bool_or(arrival = 'arrived') then 'arrived'
    when max(late_at) > now() - interval '3 hours'
         and (max(arrival_at) filter (where arrival = 'on_way') is null or max(late_at) > max(arrival_at) filter (where arrival = 'on_way')) then 'late'
    when bool_or(arrival = 'on_way') then 'on_way'
    else 'none' end
  from tickets where group_id = p_group and customer_id is not null
$$;

-- ============================================================ reminders
/** Schedules, moves or cancels the booking's reminders after any change. Safe to call any number of times. */
create or replace function booking_reminders_sync(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g record; offs int[]; o int; st int := 0; aud text; due timestamptz; why text;
begin
  select min(t.shop_id::text)::uuid as shop_id, min(t.scheduled_at) as at, bool_or(t.customer_id is not null) as cust
    into g from tickets t where t.group_id = p_group and t.status in ('booked', 'queued');
  if g.at is null or not coalesce(g.cust, false) or not booking_comms_on(g.shop_id, 'reminders') then
    if g.shop_id is not null and g.at is not null and coalesce(g.cust, false) then why := 'off';
    else
      select case when bool_or(status in ('called', 'serving', 'done', 'paid')) then 'done'
                  when bool_or(status = 'cancelled') then 'cancelled'
                  when bool_or(status in ('rejected', 'expired')) then 'rejected'
                  else 'no_time' end into why
        from tickets where group_id = p_group;
    end if;
    update booking_reminders set status = 'cancelled', reason = why, updated_at = now()
      where group_id = p_group and status = 'scheduled';
    return;
  end if;
  select array_agg(value::int) into offs from jsonb_array_elements_text(booking_comms() -> 'offsets');
  update booking_reminders set status = 'cancelled', updated_at = now(),
         reason = case when slot_at <> g.at then 'rescheduled' else 'settings' end
    where group_id = p_group and status = 'scheduled' and (slot_at <> g.at or not (offset_min = any (offs)));
  foreach o in array offs loop
    st := st + 1;
    due := g.at - make_interval(mins => o);
    continue when due <= now();   -- booked less than o minutes ahead: this one is already past
    foreach aud in array array['customer', 'staff'] loop
      insert into booking_reminders (group_id, shop_id, audience, step, offset_min, slot_at, due_at, idem_key)
      values (p_group, g.shop_id, aud, st, o, g.at, due,
              p_group::text || ':' || aud || ':' || o || ':' || extract(epoch from g.at)::bigint)
      on conflict (idem_key) do update set status = 'scheduled', reason = null, step = excluded.step, updated_at = now()
        where booking_reminders.status = 'cancelled';
    end loop;
  end loop;
end $$;

/** Every minute (pg_cron): sends the reminders that are due, checking the booking again first. */
create or replace function booking_reminders_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r booking_reminders; g record; n int := 0; k text; vars jsonb; sent int; recipient uuid; ttl text; bdy text;
begin
  for r in select * from booking_reminders where status = 'scheduled' and due_at <= now()
           order by due_at limit 500 for update skip locked loop
    begin
      select min(t.scheduled_at) as at, (array_agg(t.name order by t.group_index))[1] as nm,
             (array_agg(coalesce(t.booking_no, t.no) order by t.group_index))[1] as bno,
             (array_agg(t.customer_id order by t.group_index))[1] as cust,
             bool_or(t.arrival in ('on_way', 'arrived')) as moving
        into g from tickets t where t.group_id = r.group_id and t.status in ('booked', 'queued');
      if g.at is null then
        update booking_reminders set status = 'cancelled', reason = 'not_live', updated_at = now() where id = r.id; continue;
      elsif g.at <> r.slot_at then
        update booking_reminders set status = 'cancelled', reason = 'rescheduled', updated_at = now() where id = r.id; continue;
      elsif g.at <= now() then
        update booking_reminders set status = 'cancelled', reason = 'past', updated_at = now() where id = r.id; continue;
      elsif not booking_comms_on(r.shop_id, 'reminders') then
        update booking_reminders set status = 'cancelled', reason = 'off', updated_at = now() where id = r.id; continue;
      elsif r.due_at < now() - interval '10 minutes' then
        -- the sender was down: «half an hour left» would now be wrong
        update booking_reminders set status = 'failed', reason = 'missed', updated_at = now() where id = r.id; continue;
      end if;
      k := case r.audience when 'customer' then 'c' else 'b' end || r.step;
      vars := jsonb_build_object('shop', (select name from shops where id = r.shop_id),
        'name', coalesce(nullif(split_part(trim(g.nm), ' ', 1), ''), 'زبون'), 'no', coalesce(g.bno::text, '—'),
        'move', booking_text(case when g.moving then 'b2_move_on_way' else 'b2_move' end, '{}'::jsonb));
      ttl := booking_text(k || '_title', vars); bdy := booking_text(k || '_body', vars);
      sent := 0;
      if r.audience = 'customer' then
        if booking_notify(g.cust, r.shop_id, 'bell', 'move', ttl, bdy, '/r/' || r.group_id) then sent := 1; end if;
        perform booking_system_message(r.group_id, 'reminder:' || r.offset_min || ':' || extract(epoch from r.slot_at)::bigint,
          '⏰ تذكير: فاضل ' || r.offset_min || ' دقيقة على الميعاد (' || booking_clock(r.slot_at) || ').');
      else
        for recipient in select * from booking_staff_recipients(r.group_id) loop
          if booking_notify(recipient, r.shop_id, 'bell', 'request', ttl, bdy, '/barber?chat=' || r.group_id) then sent := sent + 1; end if;
        end loop;
      end if;
      update booking_reminders set status = 'sent', sent_at = now(), attempts = attempts + 1, updated_at = now(),
             reason = case when sent = 0 then 'muted' end
        where id = r.id;
      n := n + 1;
    exception when others then
      update booking_reminders set status = 'failed', reason = left(sqlerrm, 200), attempts = attempts + 1, updated_at = now() where id = r.id;
    end;
  end loop;
  return n;
end $$;

-- ============================================================ ticket triggers: confirmed time, system lines, reminders
create or replace function booking_mark_confirmed() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.confirmed_at is null and new.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid') then new.confirmed_at := now(); end if;
  return new;
end $$;
drop trigger if exists tickets_confirmed_at on tickets;
create trigger tickets_confirmed_at before insert or update of status on tickets
  for each row execute function booking_mark_confirmed();

create or replace function booking_ticket_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare live boolean;
begin
  if new.group_id is null or new.customer_id is null then return null; end if;
  if booking_comms_on(new.shop_id, 'chat') then
    if new.status in ('booked', 'queued') and (tg_op = 'INSERT' or old.status = 'requested') then
      perform booking_system_message(new.group_id, 'confirmed', '✅ المحل أكد الحجز.');
    end if;
    if tg_op = 'UPDATE' and new.status is distinct from old.status then
      if new.status = 'serving' then
        perform booking_system_message(new.group_id, 'started', '✂️ بدأت الحلاقة.');
      elsif new.status in ('done', 'paid', 'cancelled', 'no_show') then
        select exists (select 1 from tickets where group_id = new.group_id and status in ('requested', 'booked', 'queued', 'called', 'serving')) into live;
        if not live then
          if exists (select 1 from tickets where group_id = new.group_id and status in ('done', 'paid')) then
            perform booking_system_message(new.group_id, 'done', '💈 الحلاقة خلصت. نعيمًا!');
          elsif new.status = 'cancelled' and old.status in ('booked', 'queued', 'called') then
            perform booking_system_message(new.group_id, 'cancelled', '❌ الحجز اتلغى.');
          end if;
        end if;
      end if;
    end if;
    if tg_op = 'UPDATE' and new.scheduled_at is distinct from old.scheduled_at and old.scheduled_at is not null
       and new.scheduled_at is not null and old.status in ('booked', 'queued') and new.status in ('booked', 'queued') then
      perform booking_system_message(new.group_id, 'rescheduled:' || extract(epoch from new.scheduled_at)::bigint,
        '🕒 الميعاد اتغيّر: ' || to_char(new.scheduled_at at time zone 'Africa/Cairo', 'DD/MM') || ' ' || booking_clock(new.scheduled_at) || '.');
    end if;
  end if;
  if tg_op = 'INSERT' or new.status is distinct from old.status or new.scheduled_at is distinct from old.scheduled_at then
    perform booking_reminders_sync(new.group_id);
  end if;
  perform booking_chat_bump(new.group_id);
  return null;
end $$;
drop trigger if exists tickets_booking_events on tickets;
create trigger tickets_booking_events after insert or update of status, scheduled_at, arrival, late_at, staff_late_at on tickets
  for each row execute function booking_ticket_events();

create or replace function booking_chat_bump_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform booking_chat_bump(new.group_id);
  return null;
end $$;
drop trigger if exists booking_messages_bump on booking_messages;
create trigger booking_messages_bump after insert on booking_messages for each row execute function booking_chat_bump_trigger();
drop trigger if exists booking_reads_bump_new on booking_message_reads;
create trigger booking_reads_bump_new after insert on booking_message_reads for each row
  when (new.last_seen > 0 or new.last_delivered > 0) execute function booking_chat_bump_trigger();
drop trigger if exists booking_reads_bump on booking_message_reads;
create trigger booking_reads_bump after update of last_seen, last_delivered on booking_message_reads for each row
  when (old.last_seen is distinct from new.last_seen or old.last_delivered is distinct from new.last_delivered)
  execute function booking_chat_bump_trigger();

-- ============================================================ chat RPCs
drop function if exists booking_chat_send(uuid, text);
/**
 * Sends a message: p_kind 'text' (p_body), 'image' (p_image: a path the upload route stored under this booking),
 * or 'location' (staff: the shop's stored coordinates as a Google Maps directions link). p_client makes a retry
 * safe: the same id twice gives the first message back.
 */
create or replace function booking_chat_send(p_group uuid, p_body text default null, p_client uuid default null,
                                             p_kind text default 'text', p_image text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); a record; body_ text; mid bigint; s shops; preview text; recipient uuid; who text;
begin
  p_kind := coalesce(p_kind, 'text');
  if p_kind not in ('text', 'image', 'location') then
    raise exception 'نوع الرسالة مش مظبوط.' using errcode = 'P0001', hint = 'bad_message';
  end if;
  select * into a from booking_chat_access(p_group, u);
  if not found then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not a.chat_open then raise exception 'رسايل الحجز اتقفلت.' using errcode = 'P0001', hint = 'chat_closed'; end if;
  if p_client is not null then
    select id into mid from booking_messages where sender = u and client_id = p_client;
    if found then return mid; end if;
  end if;
  select * into s from shops where id = a.shop_id;
  if p_kind = 'text' then
    body_ := trim(coalesce(p_body, ''));
    if char_length(body_) not between 1 and 1000 then
      raise exception 'اكتب رسالة من حرف لحد ١٠٠٠ حرف.' using errcode = 'P0001', hint = 'bad_message';
    end if;
  elsif p_kind = 'image' then
    if p_image is null or p_image !~ ('^' || p_group::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
      raise exception 'الصورة مش مظبوطة.' using errcode = 'P0001', hint = 'bad_image';
    end if;
    body_ := '📷';
  else
    if not a.staff then raise exception 'المحل بس اللي يبعت موقعه.' using errcode = 'P0001', hint = 'not_allowed'; end if;
    if s.lat is null or s.lng is null then
      raise exception 'المحل لسه ماحددش مكانه على الخريطة.' using errcode = 'P0001', hint = 'no_location';
    end if;
    body_ := 'https://www.google.com/maps/dir/?api=1&destination=' || s.lat || ',' || s.lng;
  end if;
  perform pg_advisory_xact_lock(hashtext('ehlaqly:booking-chat'), hashtext(u::text));
  if (select count(*) from booking_messages where sender = u and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'بعت رسايل كتير. استنى شوية وجرّب تاني.' using errcode = 'P0001', hint = 'chat_rate';
  end if;
  if p_kind = 'image' and (select count(*) from booking_messages where sender = u and kind = 'image'
                           and created_at > now() - interval '10 minutes') >= 10 then
    raise exception 'بعت صور كتير. استنى شوية وجرّب تاني.' using errcode = 'P0001', hint = 'chat_rate';
  end if;
  if p_kind = 'text' and exists (select 1 from booking_messages where sender = u and group_id = p_group and body = body_
                                 and created_at > now() - interval '10 seconds') then
    raise exception 'الرسالة دي لسه متبعتة.' using errcode = 'P0001', hint = 'chat_repeat';
  end if;
  insert into booking_messages (group_id, sender, staff, body, kind, image_path, client_id)
  values (p_group, u, a.staff, body_, p_kind, case when p_kind = 'image' then p_image end, p_client)
  returning id into mid;
  preview := case p_kind when 'text' then left(body_, 80) when 'image' then '📷 صورة' else '📍 موقع المحل' end;
  if a.staff then
    perform booking_notify(a.customer_id, a.shop_id, 'bell', 'chat',
      booking_text('chat_customer_title', jsonb_build_object('shop', s.name)), preview, '/r/' || p_group, p_group, true);
  else
    select coalesce(nullif(split_part(trim((array_agg(name order by group_index))[1]), ' ', 1), ''), 'زبون') into who
      from tickets where group_id = p_group;
    for recipient in select * from booking_staff_recipients(p_group) loop
      perform booking_notify(recipient, a.shop_id, 'bell', 'chat',
        booking_text('chat_staff_title', jsonb_build_object('name', who)), preview, '/barber?chat=' || p_group, p_group, true);
    end loop;
  end if;
  return mid;
end $$;

-- live version: 20261212000120_app_store_safeguards; history stays readable after the chat closes, 50 a page, kinds,
-- and sent / delivered / read on my own messages
create or replace function booking_chat_list(p_group uuid, p_before bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); a record; seen bigint; messages jsonb; other_read bigint; other_got bigint;
begin
  select * into a from booking_chat_access(p_group, u);
  if not found then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select coalesce(max(r.last_seen), 0), coalesce(max(greatest(r.last_delivered, r.last_seen)), 0) into other_read, other_got
    from booking_message_reads r where r.group_id = p_group
      and case when a.staff then r.reader = a.customer_id else r.reader <> a.customer_id end;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind,
           'body', case when m.kind = 'image' then null else m.body end,
           'mine', m.kind <> 'system' and m.staff = a.staff, 'at', m.created_at,
           'client', case when m.sender = u then m.client_id end,
           'state', case when m.kind = 'system' or m.staff <> a.staff then null
                         when m.id <= other_read then 'read' when m.id <= other_got then 'delivered' else 'sent' end)
         order by m.id), '[]'::jsonb), max(m.id)
    into messages, seen
    from (select * from booking_messages where group_id = p_group and safety_visible('booking', id::text, sender)
            and (p_before is null or id < p_before)
          order by id desc limit 50) m;
  if seen is not null and p_before is null then
    insert into booking_message_reads (group_id, reader, last_seen, last_delivered) values (p_group, u, seen, seen)
    on conflict (group_id, reader) do update set last_seen = greatest(booking_message_reads.last_seen, excluded.last_seen),
      last_delivered = greatest(booking_message_reads.last_delivered, excluded.last_delivered);
  end if;
  return messages;
end $$;

-- live version: 20261212000117_booking_calls_chat; unread counts (not booleans), system lines don't count, and
-- what my device received is marked delivered
create or replace function booking_chat_badges(p_groups uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb := '{}'::jsonb; g uuid; a record; newest bigint; seen bigint; unread int;
begin
  if auth.uid() is null then return res; end if;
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

/** The chat is on screen (p_viewing) or not: while it is, chat pushes to me are skipped. Called every ~20 s while open. */
create or replace function booking_chat_seen(p_group uuid, p_viewing boolean) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if not exists (select 1 from booking_chat_access(p_group, u)) then
    raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  insert into booking_message_reads (group_id, reader, last_seen, viewing_until)
  values (p_group, u, 0, case when p_viewing then now() + interval '45 seconds' end)
  on conflict (group_id, reader) do update set viewing_until = excluded.viewing_until;
end $$;

/** The chat's header and what this side may do: booking number, time, status, arrival, quick replies. No phone numbers. */
create or replace function booking_chat_head(p_group uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); a record; g record; s shops; cfg jsonb := booking_comms();
begin
  select * into a from booking_chat_access(p_group, u);
  if not found then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into s from shops where id = a.shop_id;
  select min(coalesce(t.booking_no, t.no)) filter (where t.group_index is not distinct from 1 or t.group_index is null) as bno,
         min(t.scheduled_at) as at, min(t.created_at) as created,
         (array_agg(t.name order by t.group_index))[1] as nm,
         coalesce((array_agg(t.status order by case when t.status in ('serving', 'called', 'queued', 'booked') then 0 else 1 end, t.group_index))[1], 'cancelled') as status,
         bool_or(t.status in ('booked', 'queued', 'called')) as can_act,
         max(t.late_minutes) filter (where t.late_at > now() - interval '3 hours') as late_min,
         max(t.staff_late_minutes) filter (where t.staff_late_at > now() - interval '3 hours') as staff_late_min,
         max(coalesce(t.chat_closed_at, t.finished_at)) filter (where t.status in ('done', 'paid')) as done_at,
         bool_or(t.status in ('booked', 'queued', 'called', 'serving')) as live
    into g from tickets t where t.group_id = p_group and t.customer_id = a.customer_id;
  return jsonb_build_object(
    'booking_no', g.bno, 'at', g.at, 'created_at', g.created, 'status', g.status,
    'shop', s.name, 'customer', coalesce(nullif(split_part(trim(g.nm), ' ', 1), ''), 'زبون'),
    'staff', a.staff, 'open', a.chat_open,
    'closes_at', case when a.chat_open and not g.live and g.done_at is not null
                      then g.done_at + make_interval(hours => coalesce((cfg ->> 'chat_hours')::int, 24)) end,
    'arrival', booking_arrival_state(p_group), 'late_min', g.late_min, 'staff_late_min', g.staff_late_min,
    'can_act', coalesce(g.can_act, false) and booking_comms_on(a.shop_id, 'arrival'),
    'can_location', a.staff and s.lat is not null and s.lng is not null,
    'quick', case when a.staff then cfg -> 'quick_barber' else cfg -> 'quick_customer' end);
end $$;

/** Paths of image messages I may see in this booking (the server signs them for an hour). */
create or replace function booking_chat_images(p_group uuid, p_ids bigint[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if not exists (select 1 from booking_chat_access(p_group, u)) then
    raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'path', m.image_path))
    from booking_messages m where m.group_id = p_group and m.kind = 'image' and m.id = any (p_ids[1:50])
      and safety_visible('booking', m.id::text, m.sender)), '[]'::jsonb);
end $$;

-- ============================================================ arrival and late
/**
 * Customer: «أنا في الطريق» (on_way) or «وصلت المحل» (arrived) on a confirmed booking. One chat line and one push to
 * the shop per state, however many taps. Never starts the service or moves the queue.
 */
create or replace function booking_arrival(p_group uuid, p_state text) returns text
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); g record; recipient uuid; vars jsonb;
begin
  if p_state is null or p_state not in ('on_way', 'arrived') then
    raise exception 'اختار حالتك.' using errcode = 'P0001', hint = 'bad_arrival';
  end if;
  select min(shop_id::text)::uuid as shop_id, (array_agg(name order by group_index))[1] as nm,
         (array_agg(coalesce(booking_no, no) order by group_index))[1] as bno,
         bool_or(arrival = 'arrived') as arrived, bool_or(arrival = 'on_way') as on_way, count(*) as n
    into g from tickets where group_id = p_group and customer_id = u and status in ('booked', 'queued', 'called');
  if g.n = 0 or not booking_comms_on(g.shop_id, 'arrival') then
    raise exception 'الحجز ده مش متاح دلوقتي.' using errcode = 'P0001', hint = 'arrival_closed';
  end if;
  if g.arrived then return 'arrived'; end if;
  if p_state = 'on_way' and g.on_way then return 'on_way'; end if;
  perform pg_advisory_xact_lock(hashtext('ehlaqly:arrival'), hashtext(p_group::text));
  update tickets set arrival = p_state, arrival_at = now()
    where group_id = p_group and customer_id = u and status in ('booked', 'queued', 'called');
  if not booking_system_message(p_group, 'arrival:' || p_state,
       case p_state when 'on_way' then '🚶 الزبون في الطريق.' else '📍 الزبون وصل المحل.' end) then
    return p_state;
  end if;
  vars := jsonb_build_object('name', coalesce(nullif(split_part(trim(g.nm), ' ', 1), ''), 'زبون'), 'no', coalesce(g.bno::text, '—'));
  for recipient in select * from booking_staff_recipients(p_group) loop
    perform booking_notify(recipient, g.shop_id, 'bell', 'request', booking_text(p_state || '_title', vars),
                           booking_text(p_state || '_body', vars), '/barber?chat=' || p_group);
  end loop;
  return p_state;
end $$;

-- live version: 20261212000322_booking_late_notice; any value 1–120 minutes, both sides, a system line in the chat,
-- staff picked by the worker scope. The official time never moves.
create or replace function booking_late(p_group uuid, p_minutes int) returns int
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); n int; used int; shop_ uuid; nm text; recipient uuid; cust uuid;
begin
  if p_minutes is null or p_minutes not between 1 and 120 then
    raise exception 'اختار هتتأخر قد إيه (من ١ لـ ١٢٠ دقيقة).' using errcode = 'P0001', hint = 'bad_late';
  end if;
  select count(*), max(late_count), (array_agg(shop_id))[1], (array_agg(name order by group_index))[1]
    into n, used, shop_, nm
    from tickets where group_id = p_group and customer_id = u and status in ('booked', 'queued', 'called');
  if n > 0 then
    if used >= 3 then
      raise exception 'بلّغت المحل 3 مرات. لو محتاج حاجة كلّمه على طول.' using errcode = 'P0001', hint = 'late_limit';
    end if;
    update tickets set late_minutes = p_minutes, late_at = now(), late_count = late_count + 1
      where group_id = p_group and customer_id = u and status in ('booked', 'queued', 'called');
    perform booking_system_message(p_group, 'late:c:' || (used + 1), '⏳ الزبون هيتأخر حوالي ' || p_minutes || ' دقيقة.');
    for recipient in select * from booking_staff_recipients(p_group) loop
      perform booking_notify(recipient, shop_, 'bell', 'changes', 'زبون هيتأخر',
        coalesce(nullif(trim(nm), ''), 'زبون') || ' هيتأخر حوالي ' || p_minutes || ' دقيقة.', '/barber?chat=' || p_group);
    end loop;
    return 3 - (used + 1);
  end if;
  -- the shop side
  select count(*), max(staff_late_count), (array_agg(shop_id))[1], (array_agg(customer_id))[1]
    into n, used, shop_, cust
    from tickets where group_id = p_group and customer_id is not null and status in ('booked', 'queued', 'called');
  if n = 0 or not booking_staff_ok(shop_, p_group, u) then
    raise exception 'الحجز ده مش متاح تبلّغ فيه بتأخير.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  if used >= 3 then
    raise exception 'بلّغت الزبون 3 مرات. لو محتاج حاجة كلّمه على طول.' using errcode = 'P0001', hint = 'late_limit';
  end if;
  update tickets set staff_late_minutes = p_minutes, staff_late_at = now(), staff_late_count = staff_late_count + 1
    where group_id = p_group and customer_id is not null and status in ('booked', 'queued', 'called');
  perform booking_system_message(p_group, 'late:s:' || (used + 1), '⏳ المحل هيتأخر حوالي ' || p_minutes || ' دقيقة.');
  perform booking_notify(cust, shop_, 'bell', 'changes', 'المحل هيتأخر شوية',
    (select name from shops where id = shop_) || ' هيتأخر حوالي ' || p_minutes || ' دقيقة. ميعادك زي ما هو.', '/r/' || p_group);
  return 3 - (used + 1);
end $$;

-- ============================================================ the desk shows arrival
-- live version: 20261212000310_daily_booking_references; adds arrival, late and whether I may chat (worker scope)
create or replace function shop_accepted(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'group_id', t.group_id, 'no', t.no, 'booking_no', t.booking_no, 'name', t.name, 'phone', coalesce(p.phone, t.phone),
                                        'services', to_jsonb(t.services), 'price', t.price, 'status', t.status,
                                        'scheduled_at', t.scheduled_at, 'accepted_at', t.responded_at,
                                        'style', t.style, 'note', t.style_note,
                                        'free_visit', coalesce(t.group_index, 1) = 1 and loyalty_free_next(t.shop_id, t.customer_id),
                                        'arrival', case when t.customer_id is not null then booking_arrival_state(t.group_id) end,
                                        'late_min', case when t.late_at > now() - interval '3 hours' then t.late_minutes end,
                                        'can_chat', t.customer_id is not null and t.group_id is not null and booking_comms_on(t.shop_id, 'chat')
                                                    and booking_staff_ok(t.shop_id, t.group_id, auth.uid()))
                     order by (t.status = 'booked'), coalesce(t.scheduled_at, t.responded_at), t.queue_pos)
    from tickets t left join profiles p on p.id = t.customer_id
    where t.shop_id = p_shop and t.status in ('booked', 'queued', 'called', 'serving')), '[]'::jsonb);
end $$;

-- live version: 20261212000322_booking_late_notice; staff also see the arrival and the booking id (for the chat)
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
        'late_min', case when staff and t.late_at > now() - interval '2 hours' then t.late_minutes end,
        'arrival', case when staff and t.customer_id is not null then booking_arrival_state(t.group_id) end,
        'chat', case when staff and t.customer_id is not null and t.group_id is not null and booking_comms_on(p_shop, 'chat')
                      and booking_staff_ok(p_shop, t.group_id, auth.uid()) then t.group_id end) order by t.queue_pos)
      from tickets t join shop_estimate(p_shop) e on e.ticket_id = t.id), '[]'),
    'next_no', (select next_ticket_no from shops where id = p_shop)
  ) into res;
  return res;
end $$;

-- live version: 20261212000130_propose_new_time; the «ميعادك قرّب» push at 15 minutes is skipped when the booking's own
-- reminder covers it (one push, not two)
create or replace function requests_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; t record; no_ int; front int; nos int[];
begin
  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'requested'
      and ((proposed_at is null and scheduled_at is null and requested_at < now() - interval '10 minutes')
        or (proposed_at is null and scheduled_at is not null and (requested_at < now() - interval '10 minutes' or scheduled_at < now() + interval '15 minutes'))
        -- a time the shop proposed waits 30 minutes for the customer, and never past 15 minutes before it
        or (proposed_at is not null and (requested_at < now() - interval '30 minutes' or proposed_at < now() + interval '15 minutes')))
    group by group_id
  loop
    update tickets set status = 'expired', responded_at = now() where group_id = r.group_id and status = 'requested';
    perform notify_user(r.cust, r.sid, 'warn', 'المحل ما ردش على طلبك', 'جرّب تحجز في محل تاني قريب، أو اتصل بالمحل.');
    n := n + 1;
  end loop;

  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'booked' and scheduled_at <= now() + interval '15 minutes' group by group_id
  loop
    perform lock_shop(r.sid);
    select coalesce(min(queue_pos), 1) into front from tickets where shop_id = r.sid and status = 'queued';
    nos := '{}';
    for t in select id, group_index from tickets where group_id = r.group_id and status = 'booked' order by group_index loop
      update shops set next_ticket_no = next_ticket_no + 1 where id = r.sid returning next_ticket_no - 1 into no_;
      -- appointments go ahead of walk-ins who are still waiting
      update tickets set status = 'queued', no = no_, queue_pos = front - 100 + t.group_index where id = t.id;
      nos := nos || no_;
    end loop;
    if not exists (select 1 from booking_reminders where group_id = r.group_id and audience = 'customer'
                   and status in ('scheduled', 'sent') and offset_min <= 20) then
      perform notify_user(r.cust, r.sid, 'bell', 'ميعادك قرّب',
        format('رقمك %s. اتحرك على المحل دلوقتي.', array_to_string(array(select '#' || x from unnest(nos) x), ' و')));
    end if;
    perform settle_shop(r.sid, now());
    n := n + 1;
  end loop;
  return n;
end $$;

-- ============================================================ admin
/** Admin: the booking chat and reminder settings. */
create or replace function admin_booking_comms() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return booking_comms();
end $$;

/**
 * Admin: change the settings. Known keys only: chat, reminders (on/off), offsets (one or two minutes 5–180, the
 * earlier first), chat_hours (1–168), texts (known keys, 1–300 characters), quick_customer / quick_barber (up to 12
 * replies of 1–60 characters). Upcoming bookings are rescheduled at once. The change is in the audit log (app_settings).
 */
create or replace function admin_booking_comms_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb := coalesce((select value from app_settings where key = 'booking_comms'), '{}'::jsonb);
        d jsonb := booking_comms_defaults(); k text; offs int[]; texts jsonb; q jsonb; g uuid; hours int;
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'الإعدادات مش مظبوطة.' using errcode = 'P0001', hint = 'bad_settings'; end if;
  foreach k in array array['chat', 'reminders'] loop
    if p ? k then
      if jsonb_typeof(p -> k) <> 'boolean' then raise exception 'الإعدادات مش مظبوطة.' using errcode = 'P0001', hint = 'bad_settings'; end if;
      v := v || jsonb_build_object(k, p -> k);
    end if;
  end loop;
  if p ? 'offsets' then
    if jsonb_typeof(p -> 'offsets') <> 'array' then raise exception 'الإعدادات مش مظبوطة.' using errcode = 'P0001', hint = 'bad_settings'; end if;
    select array_agg(x.value::int order by x.value::int desc) into offs
      from jsonb_array_elements_text(p -> 'offsets') x where x.value ~ '^[0-9]{1,3}$';
    if offs is null or cardinality(offs) not between 1 and 2 or cardinality(offs) <> jsonb_array_length(p -> 'offsets')
       or exists (select 1 from unnest(offs) o where o not between 5 and 180) or (cardinality(offs) = 2 and offs[1] = offs[2]) then
      raise exception 'مواعيد التذكير: رقم أو رقمين مختلفين من ٥ لـ ١٨٠ دقيقة.' using errcode = 'P0001', hint = 'bad_settings';
    end if;
    v := v || jsonb_build_object('offsets', to_jsonb(offs));
  end if;
  if p ? 'chat_hours' then
    hours := case when jsonb_typeof(p -> 'chat_hours') = 'number' and (p ->> 'chat_hours') ~ '^[0-9]{1,3}$' then (p ->> 'chat_hours')::int end;
    if hours is null or hours not between 1 and 168 then
      raise exception 'مدة الشات بعد الحجز: من ١ لـ ١٦٨ ساعة.' using errcode = 'P0001', hint = 'bad_settings';
    end if;
    v := v || jsonb_build_object('chat_hours', hours);
  end if;
  if p ? 'texts' then
    if jsonb_typeof(p -> 'texts') <> 'object' then raise exception 'الإعدادات مش مظبوطة.' using errcode = 'P0001', hint = 'bad_settings'; end if;
    texts := coalesce(v -> 'texts', '{}'::jsonb);
    for k in select key from jsonb_each(p -> 'texts') loop
      if not (d -> 'texts' ? k) or jsonb_typeof(p -> 'texts' -> k) <> 'string'
         or char_length(trim(p -> 'texts' ->> k)) not between 1 and 300 then
        raise exception 'نص الإشعار لازم يكون من حرف لـ ٣٠٠ حرف.' using errcode = 'P0001', hint = 'bad_settings';
      end if;
      texts := texts || jsonb_build_object(k, trim(p -> 'texts' ->> k));
    end loop;
    v := v || jsonb_build_object('texts', texts);
  end if;
  foreach k in array array['quick_customer', 'quick_barber'] loop
    if p ? k then
      q := p -> k;
      if jsonb_typeof(q) <> 'array' or jsonb_array_length(q) > 12
         or exists (select 1 from jsonb_array_elements(q) e where jsonb_typeof(e) <> 'string' or char_length(trim(e #>> '{}')) not between 1 and 60) then
        raise exception 'الردود السريعة: لحد ١٢ رد، كل رد من حرف لـ ٦٠ حرف.' using errcode = 'P0001', hint = 'bad_settings';
      end if;
      v := v || jsonb_build_object(k, (select coalesce(jsonb_agg(trim(e #>> '{}')), '[]'::jsonb) from jsonb_array_elements(q) e));
    end if;
  end loop;
  insert into app_settings (key, value, updated_at, updated_by) values ('booking_comms', v, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  for g in select distinct group_id from tickets where group_id is not null and customer_id is not null
             and status in ('booked', 'queued') and scheduled_at > now() loop
    perform booking_reminders_sync(g);
  end loop;
  return booking_comms();
end $$;

/** Admin: numbers for the last p_days days (1–90). */
create or replace function admin_booking_comms_stats(p_days int default 7) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 90));
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object(
    'days', least(greatest(coalesce(p_days, 7), 1), 90),
    'messages', (select count(*) from booking_messages where created_at > since and kind <> 'system'),
    'images', (select count(*) from booking_messages where created_at > since and kind = 'image'),
    'chats', (select count(distinct group_id) from booking_messages where created_at > since and kind <> 'system'),
    'on_way', (select count(*) from booking_messages where created_at > since and event = 'arrival:on_way'),
    'arrived', (select count(*) from booking_messages where created_at > since and event = 'arrival:arrived'),
    'late', (select count(*) from booking_messages where created_at > since and event like 'late:%'),
    'reminders', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) as n from booking_reminders
                            where due_at > since group by status) x), '{}'::jsonb),
    'reports_open', (select count(*) from safety_reports where kind = 'booking' and resolved_at is null));
end $$;

/** Admin: the reminder log, newest first, 50 a page (p_before = the last id seen); p_status filters. No phone numbers. */
create or replace function admin_booking_reminders(p_status text default null, p_before bigint default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (
    select r.id, r.status, r.reason, r.audience, r.offset_min, r.due_at, r.slot_at, r.sent_at, r.attempts, r.group_id,
           s.name as shop, (select min(t.booking_no) from tickets t where t.group_id = r.group_id) as booking_no
    from booking_reminders r join shops s on s.id = r.shop_id
    where (p_status is null or r.status = p_status) and (p_before is null or r.id < p_before)
    order by r.id desc limit 50) x), '[]'::jsonb);
end $$;

/**
 * Admin: send a failed reminder again, only while it still makes sense (same booking time, still confirmed, enough
 * time left for its text). A row is sent once at most, so this can never double a reminder.
 */
create or replace function admin_booking_reminder_retry(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r booking_reminders;
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into r from booking_reminders where id = p_id for update;
  if not found or r.status <> 'failed' then
    raise exception 'التذكير ده مش فاشل.' using errcode = 'P0001', hint = 'retry_not_allowed';
  end if;
  if r.slot_at <= now() + make_interval(mins => greatest(r.offset_min / 2, 5))
     or not exists (select 1 from tickets where group_id = r.group_id and status in ('booked', 'queued') and scheduled_at = r.slot_at) then
    raise exception 'الحجز اتغيّر أو الوقت قرّب. مينفعش نعيد التذكير ده.' using errcode = 'P0001', hint = 'retry_not_allowed';
  end if;
  update booking_reminders set status = 'scheduled', due_at = now(), reason = 'retry', updated_at = now() where id = p_id;
end $$;

drop trigger if exists platform_audit on booking_reminders;
create trigger platform_audit after insert or update or delete on booking_reminders
  for each row execute function platform_audit_row('staff', 'id');

-- live version: 20261212000221_platform_roles_mfa_audit; images show as «📷 صورة» with the message id, and every look
-- is written to platform_audit_log (no longer stable: it writes)
create or replace function admin_safety_reports() returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at), '[]'::jsonb) into res from (
    select a.id, a.kind, a.created_at, case a.kind
      when 'booking' then (select case when kind = 'image' then '📷 صورة' else body end from booking_messages where id = a.content_id::bigint)
      when 'home' then (select body from home_messages where id = a.content_id::bigint)
      when 'review' then (select comment from reviews where safety_id = a.content_id::uuid)
      when 'reply' then (select reply from reviews where safety_id = a.content_id::uuid)
    end as body,
    a.kind = 'booking' and exists (select 1 from booking_messages where id = a.content_id::bigint and kind = 'image') as image
    from safety_reports a where a.resolved_at is null order by a.created_at limit 100
  ) r;
  insert into platform_audit_log (actor, actor_role, aal, action, target_table, target_id, after)
  values (auth.uid(), platform_role(auth.uid()), jwt_claims() ->> 'aal', 'view', 'safety_reports', null,
          jsonb_build_object('ids', (select coalesce(jsonb_agg(e -> 'id'), '[]'::jsonb) from jsonb_array_elements(res) e)));
  return res;
end $$;

/** Admin (moderation): the stored path of a reported image, for the server to sign. Every look is logged. */
create or replace function admin_safety_image(p_report bigint) returns text
language plpgsql security definer set search_path = public as $$
declare p text;
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select m.image_path into p from safety_reports a join booking_messages m on m.id = a.content_id::bigint
    where a.id = p_report and a.kind = 'booking' and m.kind = 'image';
  if p is null then raise exception 'مفيش صورة في البلاغ ده.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  insert into platform_audit_log (actor, actor_role, aal, action, target_table, target_id)
  values (auth.uid(), platform_role(auth.uid()), jwt_claims() ->> 'aal', 'view_image', 'safety_reports', p_report::text);
  return p;
end $$;

-- ============================================================ storage, realtime, cron, backfill (Supabase only where noted)
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    execute $q$
      insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('booking-chat', 'booking-chat', false, 2097152, array['image/jpeg', 'image/webp', 'image/png'])
      on conflict (id) do nothing
    $q$;
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'booking_chat_events') then
    alter publication supabase_realtime add table booking_chat_events;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-booking-reminders', '* * * * *', 'select public.booking_reminders_tick()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-booking-reminders')
    $q$;
  end if;
end $$;

-- upcoming confirmed bookings get their reminders now
do $$
declare g uuid;
begin
  for g in select distinct group_id from tickets where group_id is not null and customer_id is not null
             and status in ('booked', 'queued') and scheduled_at > now() loop
    perform booking_reminders_sync(g);
  end loop;
end $$;

-- ============================================================ grants
do $$
declare f text;
begin
  revoke all on table booking_reminders, booking_chat_events from public;
  foreach f in array array[
    'booking_comms_defaults()', 'booking_comms()', 'booking_comms_on(uuid, text)', 'booking_text(text, jsonb)', 'booking_clock(timestamptz)',
    'booking_staff_ok(uuid, uuid, uuid)', 'booking_staff_recipients(uuid)', 'booking_chat_access(uuid, uuid)',
    'booking_chat_bump(uuid)', 'booking_system_message(uuid, text, text)',
    'booking_notify(uuid, uuid, text, text, text, text, text, uuid, boolean)', 'booking_arrival_state(uuid)',
    'booking_reminders_sync(uuid)', 'booking_reminders_tick()', 'booking_mark_confirmed()', 'booking_ticket_events()',
    'booking_chat_bump_trigger()', 'requests_tick()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f); end if;
  end loop;
  foreach f in array array[
    'booking_chat_send(uuid, text, uuid, text, text)', 'booking_chat_list(uuid, bigint)', 'booking_chat_badges(uuid[])',
    'booking_chat_seen(uuid, boolean)', 'booking_chat_head(uuid)', 'booking_chat_images(uuid, bigint[])', 'booking_chat_member(uuid)',
    'booking_arrival(uuid, text)', 'booking_late(uuid, int)',
    'admin_booking_comms()', 'admin_booking_comms_set(jsonb)', 'admin_booking_comms_stats(int)', 'admin_booking_reminders(text, bigint)',
    'admin_booking_reminder_retry(bigint)', 'admin_safety_reports()', 'admin_safety_image(bigint)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table booking_reminders, booking_chat_events from anon, authenticated;
    grant select on table booking_chat_events to authenticated;
  end if;
end $$;
