alter table shops add column share_contact_after_booking boolean not null default true;
alter table tickets add column chat_closed_at timestamptz;
create index tickets_chat_group on tickets (group_id, group_index) where group_id is not null;

create table booking_messages (
  id bigint generated always as identity primary key,
  group_id uuid not null,
  sender uuid not null references profiles(id),
  staff boolean not null,
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index booking_messages_group on booking_messages (group_id, id desc);
create index booking_messages_rate on booking_messages (sender, created_at desc);
alter table booking_messages enable row level security;

create table booking_message_reads (
  group_id uuid not null,
  reader uuid not null references profiles(id),
  last_seen bigint not null,
  primary key (group_id, reader)
);
alter table booking_message_reads enable row level security;

create function set_booking_chat_closed_at() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.group_id is null or new.status in ('requested','booked','queued','called','serving') then return new; end if;
  if tg_op = 'INSERT' then
    new.chat_closed_at := coalesce(new.finished_at, new.responded_at, new.created_at, now());
  elsif old.status in ('requested','booked','queued','called','serving') then
    new.chat_closed_at := now();
  end if;
  return new;
end $$;
create trigger tickets_booking_chat_closed before insert or update of status on tickets
  for each row execute function set_booking_chat_closed_at();

create function booking_chat_access(p_group uuid, p_user uuid)
returns table(shop_id uuid, customer_id uuid, staff boolean, chat_open boolean)
language sql stable security definer set search_path = public as $$
  select t.shop_id, t.customer_id, t.customer_id <> p_user,
    (select bool_or(x.status in ('requested','booked','queued','called','serving'))
         or max(coalesce(x.chat_closed_at, x.finished_at, x.responded_at, x.created_at)) > now() - interval '24 hours'
       from tickets x where x.group_id = t.group_id and x.shop_id = t.shop_id and x.customer_id = t.customer_id)
  from tickets t join shops s on s.id = t.shop_id and s.deleted_at is null
  join profiles p on p.id = p_user and p.deleted_at is null
  where t.group_id = p_group and t.customer_id is not null and (t.customer_id = p_user or is_shop_staff(t.shop_id))
  order by t.group_index nulls last limit 1
$$;

create function booking_ticket_info(p_group uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', s.name, 'slug', s.slug, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
      'phone', case when not a.staff and s.share_contact_after_booking and exists (
        select 1 from tickets t where t.group_id = p_group and t.shop_id = s.id and t.customer_id = a.customer_id
          and t.status in ('booked','queued','called','serving')) then s.contact_phone end,
      'chat_open', a.chat_open)
  from booking_chat_access(p_group, auth.uid()) a join shops s on s.id = a.shop_id
$$;

create function shop_booking_contact_visible(p_shop uuid, p_visible boolean default null) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_visible is not null then
    update shops set share_contact_after_booking = p_visible where id = p_shop;
  end if;
  return (select share_contact_after_booking from shops where id = p_shop);
end $$;

create function booking_chat_send(p_group uuid, p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); a record; recipient uuid; message_id bigint;
begin
  if coalesce(char_length(trim(p_body)), 0) not between 1 and 1000 then
    raise exception 'اكتب رسالة من حرف لحد ١٠٠٠ حرف.' using errcode = 'P0001';
  end if;
  select * into a from booking_chat_access(p_group, u);
  if not found then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if not a.chat_open then raise exception 'رسايل الحجز اتقفلت.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('ehlaqly:booking-chat'), hashtext(u::text));
  if (select count(*) from booking_messages where sender = u and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'بعت رسايل كتير. استنى شوية وجرّب تاني.' using errcode = 'P0001';
  end if;
  insert into booking_messages(group_id, sender, staff, body) values (p_group, u, a.staff, trim(p_body)) returning id into message_id;
  if a.staff then
    perform notify_user(a.customer_id, a.shop_id, 'bell', 'رسالة من الحلاق', 'افتح رسايل الحجز عشان تشوفها.');
  else
    for recipient in
      select s.owner_id from shops s join profiles p on p.id = s.owner_id and p.deleted_at is null where s.id = a.shop_id
      union select c.profile_id from chairs c join profiles p on p.id = c.profile_id and p.deleted_at is null where c.shop_id = a.shop_id
    loop
      perform notify_user(recipient, a.shop_id, 'bell', 'رسالة من الزبون', 'افتح رسايل الحجز عشان تشوفها.');
    end loop;
  end if;
  return message_id;
end $$;

create function booking_chat_list(p_group uuid, p_before bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); a record; seen bigint; messages jsonb;
begin
  select * into a from booking_chat_access(p_group, u);
  if not found then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if not a.chat_open then raise exception 'رسايل الحجز اتقفلت.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'mine', m.staff = a.staff, 'at', m.created_at)
                           order by m.id), '[]'::jsonb), max(m.id)
    into messages, seen
    from (select * from booking_messages where group_id = p_group and (p_before is null or id < p_before)
          order by id desc limit 100) m;
  if seen is not null and p_before is null then
    insert into booking_message_reads(group_id, reader, last_seen) values (p_group, u, seen)
    on conflict (group_id, reader) do update set last_seen = greatest(booking_message_reads.last_seen, excluded.last_seen);
  end if;
  return messages;
end $$;

create function booking_chat_badges(p_groups uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(g.id, exists (
    select 1 from booking_messages m where m.group_id = g.id and m.staff <> a.staff
      and m.id > coalesce((select r.last_seen from booking_message_reads r where r.group_id = g.id and r.reader = auth.uid()), 0)
  )), '{}'::jsonb)
  from (select distinct id from unnest(p_groups[1:100]) id) g
  cross join lateral booking_chat_access(g.id, auth.uid()) a where a.chat_open
$$;

create function shop_recent_booking_chats(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_shop_staff(p_shop) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.group_id, 'name', x.name) order by x.closed_at desc)
    from (select t.group_id, (array_agg(t.name order by t.group_index))[1] as name,
          max(coalesce(t.chat_closed_at,t.finished_at,t.responded_at,t.created_at)) as closed_at
          from tickets t where t.shop_id = p_shop and t.group_id is not null and t.customer_id is not null
          group by t.group_id
          having not bool_or(t.status in ('requested','booked','queued','called','serving'))
            and max(coalesce(t.chat_closed_at,t.finished_at,t.responded_at,t.created_at)) > now() - interval '24 hours'
          order by closed_at desc limit 30) x), '[]'::jsonb);
end $$;

revoke all on table booking_messages, booking_message_reads from public;
revoke all on function set_booking_chat_closed_at(), booking_chat_access(uuid, uuid), booking_ticket_info(uuid),
  shop_booking_contact_visible(uuid, boolean), booking_chat_send(uuid, text), booking_chat_list(uuid, bigint), booking_chat_badges(uuid[]),
  shop_recent_booking_chats(uuid) from public;
do $$ declare cols text; begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table booking_messages, booking_message_reads from anon, authenticated;
    revoke all on function set_booking_chat_closed_at(), booking_chat_access(uuid, uuid) from anon, authenticated;
    revoke all on function booking_ticket_info(uuid), shop_booking_contact_visible(uuid, boolean),
      booking_chat_send(uuid, text), booking_chat_list(uuid, bigint), booking_chat_badges(uuid[]), shop_recent_booking_chats(uuid) from anon;
    grant execute on function booking_ticket_info(uuid), shop_booking_contact_visible(uuid, boolean),
      booking_chat_send(uuid, text), booking_chat_list(uuid, bigint), booking_chat_badges(uuid[]), shop_recent_booking_chats(uuid) to authenticated;
    revoke select on table tickets from anon, authenticated;
    revoke select (phone, chat_closed_at) on tickets from anon, authenticated;
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols from information_schema.columns
      where table_schema = 'public' and table_name = 'tickets' and column_name not in ('phone', 'chat_closed_at');
    execute format('grant select (%s) on tickets to anon, authenticated', cols);
  end if;
end $$;

create or replace function shop_requests(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(r order by r->>'requested_at') from (
      select jsonb_build_object('request_id', t.group_id, 'name', min(p.full_name), 'people', count(*),
                                'requested_at', min(t.requested_at), 'scheduled_at', min(t.scheduled_at),
                                'price', sum(t.price), 'duration_min', sum(t.duration_min),
                                'no_shows', coalesce(max(p.no_shows), 0),
                                'visits', visits_at(p_shop, (array_agg(t.customer_id))[1]),
                                'free_visit', loyalty_free_next(p_shop, (array_agg(t.customer_id))[1]),
                                'members', jsonb_agg(jsonb_build_object('services', to_jsonb(t.services), 'price', t.price,
                                                                        'style', t.style, 'note', t.style_note) order by t.group_index)) as r
      from tickets t left join profiles p on p.id = t.customer_id
      where t.shop_id = p_shop and t.status = 'requested'
      group by t.group_id) x), '[]'::jsonb);
end $$;

create or replace function shop_accepted(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'group_id', t.group_id, 'no', t.no, 'name', t.name, 'phone', coalesce(p.phone, t.phone),
                                        'services', to_jsonb(t.services), 'price', t.price, 'status', t.status,
                                        'scheduled_at', t.scheduled_at, 'accepted_at', t.responded_at,
                                        'style', t.style, 'note', t.style_note,
                                        'free_visit', coalesce(t.group_index, 1) = 1 and loyalty_free_next(t.shop_id, t.customer_id))
                     order by (t.status = 'booked'), coalesce(t.scheduled_at, t.responded_at), t.queue_pos)
    from tickets t left join profiles p on p.id = t.customer_id
    where t.shop_id = p_shop and t.status in ('booked', 'queued', 'called', 'serving')), '[]'::jsonb);
end $$;
