-- Saved chats with «حمادة» (R24.4). Each person reads and deletes only their own, the newest 50 are kept, and
-- deleting the account deletes them. The table is closed to the browser: only the functions below reach it.
create table ai_chats (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('admin', 'barber', 'customer')),
  shop_id uuid references shops(id) on delete cascade,
  title text not null,
  lines jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((role = 'barber') = (shop_id is not null))
);
create index ai_chats_mine on ai_chats (profile_id, updated_at desc);
create index ai_chats_shop on ai_chats (shop_id) where shop_id is not null;
alter table ai_chats enable row level security;
revoke all on ai_chats from public, anon, authenticated;

-- An answer holds company or shop figures: someone who left the team or the shop no longer opens it.
create or replace function ai_chat_allowed(p_role text, p_shop uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare me jsonb;
begin
  if p_role = 'customer' then return true; end if;
  if p_role = 'barber' then return coalesce(is_shop_staff(p_shop), false); end if;
  if p_role <> 'admin' then return false; end if;
  me := platform_me();
  return coalesce(me->>'role' is not null and (me->>'aal_ok')::boolean, false);
end $$;
revoke all on function ai_chat_allowed(text, uuid) from public, anon, authenticated;

-- One question and its answer. Continues p_chat when it is the caller's own, otherwise starts a new chat.
create or replace function ai_chat_save(p_chat uuid, p_role text, p_shop uuid, p_question text, p_answer jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  u uuid := require_user(); c uuid; s uuid := case when p_role = 'barber' then p_shop end;
  q text := left(btrim(coalesce(p_question, '')), 600); added jsonb;
begin
  if not coalesce(ai_chat_allowed(p_role, s), false) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if q = '' or coalesce(p_answer->>'reply', '') = '' or octet_length(p_answer::text) > 40000 then
    raise exception 'المحادثة مش مظبوطة.' using errcode = 'P0001';
  end if;
  added := jsonb_build_array(jsonb_build_object('role', 'user', 'content', q),
    jsonb_build_object('role', 'assistant', 'content', p_answer->>'reply', 'more', p_answer));
  update ai_chats a set updated_at = clock_timestamp(),   -- the last 60 lines of a long chat
      lines = (select jsonb_agg(x.v order by x.n) from jsonb_array_elements(a.lines || added) with ordinality x(v, n)
               where x.n > jsonb_array_length(a.lines) + 2 - 60)
    where a.id = p_chat and a.profile_id = u and a.role = p_role and a.shop_id is not distinct from s
    returning a.id into c;
  if c is null then
    insert into ai_chats (profile_id, role, shop_id, title, lines, updated_at) values (u, p_role, s, left(q, 80), added, clock_timestamp()) returning id into c;
    delete from ai_chats where id in (select id from ai_chats where profile_id = u order by updated_at desc, id offset 50);
  end if;
  return c;
end $$;

create or replace function ai_chats_mine(p_role text, p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user(); s uuid := case when p_role = 'barber' then p_shop end;
begin
  if not coalesce(ai_chat_allowed(p_role, s), false) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'at', updated_at) order by updated_at desc), '[]'::jsonb)
          from ai_chats where profile_id = u and role = p_role and shop_id is not distinct from s);
end $$;

create or replace function ai_chat_open(p_chat uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user(); c ai_chats;
begin
  select * into c from ai_chats where id = p_chat and profile_id = u;
  if c.id is null then raise exception 'المحادثة مش موجودة.' using errcode = 'P0001'; end if;
  if not ai_chat_allowed(c.role, c.shop_id) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return c.lines;
end $$;

create or replace function ai_chat_delete(p_chat uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  delete from ai_chats where id = p_chat and profile_id = u;
end $$;

revoke all on function ai_chat_save(uuid, text, uuid, text, jsonb), ai_chats_mine(text, uuid), ai_chat_open(uuid), ai_chat_delete(uuid) from public, anon;
grant execute on function ai_chat_save(uuid, text, uuid, text, jsonb), ai_chats_mine(text, uuid), ai_chat_open(uuid), ai_chat_delete(uuid) to authenticated;

-- Accounts are deleted softly, so the foreign key never fires: both ways of deleting set profiles.deleted_at.
create or replace function ai_chats_forget() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from ai_chats where profile_id = new.id;
  return null;
end $$;
revoke all on function ai_chats_forget() from public, anon, authenticated;
create trigger ai_chats_forget after update of deleted_at on profiles
  for each row when (new.deleted_at is not null) execute function ai_chats_forget();

-- «نزّل بياناتي» includes the saved chats. Same function as 20261212000145_devices_data_export.sql plus assistant_chats.
create or replace function export_my_data() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user();
begin
  return jsonb_build_object(
    'exported_at', now(),
    'profile', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'role', p.role,
                  'visits', p.visits, 'no_shows', p.no_shows, 'created_at', p.created_at) from profiles p where p.id = u),
    'settings', (select prefs from user_settings where user_id = u),
    'bookings', (select coalesce(jsonb_agg(jsonb_build_object('shop', s.name, 'no', t.no, 'status', t.status, 'services', t.services,
                   'price', t.price, 'scheduled_at', t.scheduled_at, 'created_at', t.created_at) order by t.created_at desc), '[]'::jsonb)
                 from tickets t join shops s on s.id = t.shop_id where t.customer_id = u),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('shop', s.name, 'stars', r.stars, 'tags', r.tags, 'comment', r.comment,
                  'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                from reviews r join shops s on s.id = r.shop_id where r.customer_id = u),
    'favorites', (select coalesce(jsonb_agg(jsonb_build_object('shop', s.name, 'created_at', f.created_at)), '[]'::jsonb)
                  from favorites f join shops s on s.id = f.shop_id where f.customer_id = u),
    'notifications', (select coalesce(jsonb_agg(jsonb_build_object('title', n.title, 'body', n.body, 'created_at', n.created_at) order by n.created_at desc), '[]'::jsonb)
                      from (select * from notifications where user_id = u order by created_at desc limit 200) n),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'slug', s.slug, 'area', s.area, 'hours', s.hours,
                'created_at', s.created_at,
                'plan_invoices', (select coalesce(jsonb_agg(jsonb_build_object('plan', i.plan, 'cycle', i.cycle, 'egp', i.egp, 'status', i.status,
                                    'period_start', i.period_start, 'period_end', i.period_end, 'created_at', i.created_at) order by i.created_at desc), '[]'::jsonb)
                                  from invoices i where i.shop_id = s.id))), '[]'::jsonb)
              from shops s where s.owner_id = u and s.deleted_at is null),
    'assistant_chats', (select coalesce(jsonb_agg(jsonb_build_object('title', c.title, 'at', c.updated_at, 'lines',
                          (select jsonb_agg(jsonb_build_object('role', l->>'role', 'content', l->>'content')) from jsonb_array_elements(c.lines) l)) order by c.updated_at desc), '[]'::jsonb)
                        from ai_chats c where c.profile_id = u and ai_chat_allowed(c.role, c.shop_id))
  );
end $$;
