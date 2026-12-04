-- R25.8: private support conversations for signed-in customers, shop teams and platform support.
create table support_tickets (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references profiles(id) on delete cascade,
  request_key uuid not null,
  subject text not null check (char_length(subject) between 3 and 120),
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (requester, request_key)
);
create index support_tickets_requester_recent on support_tickets (requester, updated_at desc, id desc);
create index support_tickets_status_recent on support_tickets (status, updated_at desc, id desc);
create table support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references support_tickets(id) on delete cascade,
  sender uuid references profiles(id) on delete set null,
  request_key uuid not null,
  from_staff boolean not null,
  body text not null check (char_length(body) between 1 and 3000),
  created_at timestamptz not null default now(),
  unique (ticket_id, sender, request_key)
);
create index support_messages_thread on support_ticket_messages (ticket_id, created_at, id);
create index support_messages_sender_recent on support_ticket_messages (sender, created_at);
alter table support_tickets enable row level security;
alter table support_ticket_messages enable row level security;
revoke all on support_tickets, support_ticket_messages from public, anon, authenticated;

create or replace function platform_role_perms(p_role text) returns text[]
language sql immutable set search_path = public as $$
  select case p_role
    when 'super_admin' then array['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'platform', 'support.tickets']
    when 'admin'       then array['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'support.tickets']
    when 'support'     then array['stats', 'shops.read', 'accounts.read', 'moderation', 'support.tickets']
    when 'accountant'  then array['stats', 'shops.read', 'payments', 'books', 'plans.read']
    when 'marketing'   then array['stats', 'shops.read', 'coupons', 'listings', 'plans.read']
    else '{}'::text[] end
$$;

create function support_ticket_create(p_key uuid, p_subject text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); ticket uuid; subject_ text := btrim(p_subject); body_ text := btrim(p_body);
begin
  if is_anonymous() then raise exception 'سجّل بحسابك عشان تفتح طلب دعم.' using errcode = 'P0001'; end if;
  if p_key is null or coalesce(char_length(subject_), 0) not between 3 and 120
    or coalesce(char_length(body_), 0) not between 1 and 3000 then
    raise exception 'راجع عنوان طلب الدعم والرسالة.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('ehlaqly:support'), hashtext(u::text));
  select id into ticket from support_tickets where requester = u and request_key = p_key;
  if ticket is not null then return ticket; end if;
  if (select count(*) from support_tickets where requester = u and created_at > now() - interval '1 day') >= 5 then
    raise exception 'وصلت لحد طلبات الدعم النهارده. جرّب بكرة.' using errcode = 'P0001';
  end if;
  insert into support_tickets (requester, request_key, subject) values (u, p_key, subject_) returning id into ticket;
  insert into support_ticket_messages (ticket_id, sender, request_key, from_staff, body) values (ticket, u, p_key, false, body_);
  return ticket;
end $$;

create function support_ticket_list(p_staff boolean default false, p_status text default null, p_before_at timestamptz default null,
                                    p_before_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if p_staff is true and not platform_can('support.tickets') then
    raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  if (p_before_at is null) <> (p_before_id is null) or (p_status is not null and p_status not in ('open', 'resolved')) then
    raise exception 'بيانات الصفحة مش مظبوطة.' using errcode = 'P0001';
  end if;
  return (
    with found as (
      select id, subject, status, updated_at from support_tickets
      where (p_staff is true or requester = u)
        and (p_status is null or status = p_status)
        and (p_before_at is null or (updated_at, id) < (p_before_at, p_before_id))
      order by updated_at desc, id desc limit 26
    ), page as (select * from found order by updated_at desc, id desc limit 25)
    select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(page) order by updated_at desc, id desc) from page), '[]'::jsonb),
                              'hasMore', (select count(*) > 25 from found))
  );
end $$;

create function support_ticket_read(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user(); ticket support_tickets;
begin
  select * into ticket from support_tickets where id = p_ticket and (requester = u or platform_can('support.tickets'));
  if not found then raise exception 'طلب الدعم مش متاح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object('id', ticket.id, 'subject', ticket.subject, 'status', ticket.status, 'updated_at', ticket.updated_at,
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'body', body, 'from_staff', from_staff, 'created_at', created_at)
      order by created_at, id), '[]'::jsonb) from support_ticket_messages where ticket_id = ticket.id));
end $$;

create function support_ticket_reply(p_ticket uuid, p_key uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); staff boolean := platform_can('support.tickets'); ticket support_tickets; body_ text := btrim(p_body);
begin
  if p_key is null or coalesce(char_length(body_), 0) not between 1 and 3000 then
    raise exception 'اكتب رد من حرف لحد ٣٠٠٠ حرف.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('ehlaqly:support'), hashtext(u::text));
  select * into ticket from support_tickets where id = p_ticket and (requester = u or staff) for update;
  if not found then raise exception 'طلب الدعم مش متاح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if exists (select 1 from support_ticket_messages where ticket_id = p_ticket and sender = u and request_key = p_key) then return; end if;
  if ticket.status <> 'open' then raise exception 'افتح الطلب تاني عشان ترد عليه.' using errcode = 'P0001'; end if;
  if (select count(*) from support_ticket_messages where sender = u and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'بعت ردود كتير. استنى شوية وجرّب تاني.' using errcode = 'P0001';
  end if;
  insert into support_ticket_messages (ticket_id, sender, request_key, from_staff, body) values (p_ticket, u, p_key, staff and ticket.requester <> u, body_);
  update support_tickets set updated_at = clock_timestamp() where id = p_ticket;
end $$;

create function support_ticket_set_status(p_ticket uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if p_status is null or p_status not in ('open', 'resolved') then
    raise exception 'حالة الطلب مش مظبوطة.' using errcode = 'P0001';
  end if;
  update support_tickets set status = p_status, updated_at = case when status <> p_status then clock_timestamp() else updated_at end
  where id = p_ticket and (requester = u or platform_can('support.tickets'));
  if not found then raise exception 'طلب الدعم مش متاح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
end $$;

revoke all on function support_ticket_create(uuid,text,text), support_ticket_list(boolean,text,timestamptz,uuid),
  support_ticket_read(uuid), support_ticket_reply(uuid,uuid,text), support_ticket_set_status(uuid,text) from public, anon;
grant execute on function support_ticket_create(uuid,text,text), support_ticket_list(boolean,text,timestamptz,uuid),
  support_ticket_read(uuid), support_ticket_reply(uuid,uuid,text), support_ticket_set_status(uuid,text) to authenticated;
