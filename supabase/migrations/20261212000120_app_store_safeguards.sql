-- app store safeguards
create table account_deletion_requests (
  user_id uuid primary key references profiles(id) on delete cascade,
  requested_at timestamptz not null default now()
);

create table safety_blocks (
  blocker uuid not null references profiles(id) on delete cascade,
  blocked uuid not null references profiles(id) on delete cascade,
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create table safety_reports (
  id bigint generated always as identity primary key,
  reporter uuid references profiles(id) on delete set null,
  kind text not null check (kind in ('booking', 'home', 'review', 'reply')),
  content_id text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (reporter, kind, content_id)
);

create index safety_reports_pending on safety_reports (created_at) where resolved_at is null;

alter table reviews add column safety_id uuid not null default gen_random_uuid() unique;

-- Clients keep their own review-existence check. All review content goes through the moderated RPC.
drop policy if exists reviews_read on reviews;
create policy reviews_read on reviews for select to authenticated using (customer_id = auth.uid());
revoke select on reviews from public, anon, authenticated;
do $$
begin
  execute (select format('revoke select (%s) on public.reviews from public, anon, authenticated',
    string_agg(quote_ident(column_name), ', ')) from information_schema.columns
    where table_schema = 'public' and table_name = 'reviews');
end $$;
grant select (ticket_id) on reviews to authenticated;

create table safety_hidden (
  kind text not null,
  content_id text not null,
  primary key (kind, content_id)
);

alter table account_deletion_requests enable row level security;
alter table safety_blocks enable row level security;
alter table safety_reports enable row level security;
alter table safety_hidden enable row level security;
revoke all on account_deletion_requests, safety_blocks, safety_reports, safety_hidden from public, anon, authenticated;

create function account_deletion_request(p_submit boolean default false) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if not exists (select 1 from profiles where id = u and role = 'barber' and deleted_at is null) then
    raise exception 'الطلب ده لحساب الحلاق.' using errcode = 'P0001';
  end if;
  if p_submit then
    insert into account_deletion_requests(user_id) values (u) on conflict do nothing;
  end if;
  return (select requested_at from account_deletion_requests where user_id = u);
end $$;

create function admin_deletion_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone,
          'requested_at', r.requested_at) order by r.requested_at)
    from account_deletion_requests r join profiles p on p.id = r.user_id where p.deleted_at is null), '[]'::jsonb);
end $$;

create function safety_visible(p_kind text, p_id text, p_author uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from safety_hidden where kind = p_kind and content_id = p_id)
     and not exists (select 1 from safety_blocks where blocker = auth.uid() and blocked = p_author)
$$;

create function safety_action(p_kind text, p_id text, p_block boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); author uuid; found_content boolean := false;
begin
  if not exists (select 1 from profiles where id = u and deleted_at is null) then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  if p_kind = 'booking' and p_id ~ '^[1-9][0-9]{0,17}$' then
    select m.sender, true into author, found_content from booking_messages m
      cross join lateral booking_chat_access(m.group_id, u) a
      where m.id = p_id::bigint and a.chat_open;
  elsif p_kind = 'home' and p_id ~ '^[1-9][0-9]{0,17}$' then
    select m.sender, true into author, found_content from home_messages m
      where m.id = p_id::bigint and home_chat_allowed(m.request_id);
  elsif p_kind in ('review', 'reply') and p_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    select case when p_kind = 'review' then r.customer_id else s.owner_id end, true into author, found_content
      from reviews r join shops s on s.id = r.shop_id
      where r.safety_id = p_id::uuid and not r.hidden and s.deleted_at is null and s.is_verified
        and (p_kind = 'review' or nullif(r.reply, '') is not null);
  end if;
  if not coalesce(found_content, false) or author = u then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  if p_block then
    if author is null then raise exception 'الحساب ده مش متاح.' using errcode = 'P0001'; end if;
    insert into safety_blocks(blocker, blocked) values (u, author) on conflict do nothing;
  else
    perform pg_advisory_xact_lock(hashtext('ehlaqly:safety-reports'), hashtext(u::text));
    if (select count(*) from safety_reports where reporter = u and created_at > now() - interval '1 hour') >= 20 then
      raise exception 'بعت بلاغات كتير. جرّب بعد شوية.' using errcode = 'P0001';
    end if;
    insert into safety_reports(reporter, kind, content_id) values (u, p_kind, lower(p_id)) on conflict do nothing;
  end if;
end $$;

create function admin_safety_reports() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from (
    select a.id, a.kind, a.created_at, case a.kind
      when 'booking' then (select body from booking_messages where id = a.content_id::bigint)
      when 'home' then (select body from home_messages where id = a.content_id::bigint)
      when 'review' then (select comment from reviews where safety_id = a.content_id::uuid)
      when 'reply' then (select reply from reviews where safety_id = a.content_id::uuid)
    end as body
    from safety_reports a where a.resolved_at is null order by a.created_at limit 100
  ) r), '[]'::jsonb);
end $$;

create function admin_safety_resolve(p_report bigint, p_hide boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r safety_reports;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into r from safety_reports where id = p_report and resolved_at is null for update;
  if not found then return; end if;
  if p_hide then
    if r.kind = 'review' then
      perform admin_review_hide((select ticket_id from reviews where safety_id = r.content_id::uuid), true);
    else
      insert into safety_hidden(kind, content_id) values (r.kind, r.content_id) on conflict do nothing;
    end if;
    update safety_reports set resolved_at = now() where kind = r.kind and content_id = r.content_id;
  else
    update safety_reports set resolved_at = now() where id = r.id;
  end if;
end $$;

-- Filter common abusive terms before publication. Normalize Arabic marks and case first.
create function safety_filter(p_text text) returns void
language plpgsql immutable set search_path = public as $$
declare cleaned text := regexp_replace(lower(coalesce(p_text, '')), '[ـًٌٍَُِّْٰ]', '', 'g');
begin
  cleaned := translate(cleaned, 'أإآى', 'اااي');
  if cleaned ~ '(^|[^[:alnum:]])(fuck|fucking|bitch|cunt|asshole|كس[[:space:]]*امك|متناك|قحبة|شرموطة|ابن[[:space:]]+الوسخة|يا[[:space:]]+عرص)([^[:alnum:]]|$)' then
    raise exception 'عدّل النص قبل الإرسال. فيه كلام مسيء.' using errcode = 'P0001';
  end if;
end $$;

create function safety_check_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare customer uuid; shop uuid;
begin
  if tg_table_name = 'reviews' then
    if tg_op = 'INSERT' or new.comment is distinct from old.comment then perform safety_filter(new.comment); end if;
    if tg_op = 'INSERT' or new.reply is distinct from old.reply then perform safety_filter(new.reply); end if;
    return new;
  end if;
  perform safety_filter(new.body);
  if tg_table_name = 'booking_messages' then
    select t.customer_id, t.shop_id into customer, shop from tickets t where t.group_id = new.group_id limit 1;
  else
    select r.customer_id, o.shop_id into customer, shop from home_requests r
      join home_offers o on o.id = r.chosen_offer where r.id = new.request_id;
  end if;

  if exists (
    select 1 from safety_blocks b where
      (b.blocker = new.sender or b.blocked = new.sender)
      and case when new.sender = customer then exists (
        select 1 from shops s where s.id = shop and s.owner_id in (b.blocker, b.blocked)
        union all select 1 from chairs c where c.shop_id = shop and c.profile_id in (b.blocker, b.blocked)
      ) else customer in (b.blocker, b.blocked) end
  ) then raise exception 'المراسلة بين الحسابين متوقفة.' using errcode = 'P0001'; end if;
  return new;
end $$;

create trigger booking_message_safety before insert on booking_messages for each row execute function safety_check_write();
create trigger home_message_safety before insert on home_messages for each row execute function safety_check_write();
create trigger review_safety before insert or update of comment, reply on reviews for each row execute function safety_check_write();

create function safety_account_erased() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from account_deletion_requests where user_id = new.id;
  delete from safety_blocks where blocker = new.id or blocked = new.id;
  update safety_reports set reporter = null where reporter = new.id;
  update booking_messages set body = '—' where sender = new.id;
  return new;
end $$;

create trigger safety_account_erased after update of deleted_at on profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function safety_account_erased();

revoke execute on function account_deletion_request(boolean), admin_deletion_requests(),
  safety_action(text,text,boolean), admin_safety_reports(), admin_safety_resolve(bigint,boolean),
  safety_visible(text,text,uuid), safety_filter(text), safety_check_write(), safety_account_erased() from public, anon, authenticated;
grant execute on function account_deletion_request(boolean), admin_deletion_requests(),
  safety_action(text,text,boolean), admin_safety_reports(), admin_safety_resolve(bigint,boolean) to authenticated;

create or replace function booking_chat_list(p_group uuid, p_before bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); a record; seen bigint; messages jsonb;
begin
  select * into a from booking_chat_access(p_group, u);
  if not found then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if not a.chat_open then raise exception 'رسايل الحجز اتقفلت.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'mine', m.staff = a.staff, 'at', m.created_at)
                           order by m.id), '[]'::jsonb), max(m.id)
    into messages, seen
    from (select * from booking_messages where group_id = p_group and safety_visible('booking', id::text, sender) and (p_before is null or id < p_before)
          order by id desc limit 100) m;
  if seen is not null and p_before is null then
    insert into booking_message_reads(group_id, reader, last_seen) values (p_group, u, seen)
    on conflict (group_id, reader) do update set last_seen = greatest(booking_message_reads.last_seen, excluded.last_seen);
  end if;
  return messages;
end $$;

create or replace function home_messages_list(p_request uuid, p_after bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not home_chat_allowed(p_request) then raise exception 'الشات بيتفتح بعد ما الزبون يختار العرض.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender = auth.uid(), 'body', m.body, 'at', m.created_at) order by m.id)
                   from home_messages m where m.request_id = p_request and m.id > coalesce(p_after, 0) and safety_visible('home', m.id::text, m.sender)), '[]'::jsonb);
end $$;

create or replace function shop_reviews(p_shop uuid, p_limit int default 20) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
    select jsonb_build_object('id', r.safety_id, 'stars', r.stars, 'comment', r.comment, 'tags', to_jsonb(r.tags), 'at', r.created_at, 'reply', case when safety_visible('reply', r.safety_id::text, s.owner_id) then r.reply end,
                              'name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون')) as x
    from reviews r join shops s on s.id = r.shop_id left join profiles p on p.id = r.customer_id
    where r.shop_id = p_shop and not r.hidden and safety_visible('review', r.safety_id::text, r.customer_id)
    order by r.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)) y
$$;

create or replace function admin_accounts(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p_q, ''));
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'role', p.role, 'created_at', p.created_at,
      'owns', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'is_verified', s.is_verified,
                 'live_bookings', (select count(*) from tickets t where t.shop_id = s.id and t.status in ('requested', 'booked', 'queued', 'called', 'serving')),
                 'team', (select count(*) from chairs c where c.shop_id = s.id and c.profile_id is not null and c.profile_id <> p.id),
                 'pending_invoices', (select count(*) from invoices i where i.shop_id = s.id and i.status = 'pending'),
                 'paid_invoices', (select count(*) from invoices i where i.shop_id = s.id and i.status = 'paid'),
                 'receipts', (select count(*) from receipts r where r.shop_id = s.id)) order by s.created_at)
               from shops s where s.owner_id = p.id and s.deleted_at is null), '[]'::jsonb),
      'works_at', coalesce((select jsonb_agg(distinct s.name) from chairs c join shops s on s.id = c.shop_id
                            where c.profile_id = p.id and s.owner_id <> p.id and s.deleted_at is null), '[]'::jsonb)) as x
    from profiles p
    where p.deleted_at is null and p.role <> 'admin'
      and (p.role = 'barber' or exists (select 1 from shops where owner_id = p.id) or exists (select 1 from chairs where profile_id = p.id))
      and (p.id::text = q or p.full_name ilike '%' || q || '%'
           or (regexp_replace(q, '[^0-9+]', '', 'g') <> '' and coalesce(p.phone, '') like '%' || regexp_replace(q, '[^0-9+]', '', 'g') || '%'))
    order by p.full_name limit 30) y), '[]'::jsonb);
end $$;

create or replace function home_send(p_request uuid, p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare mid bigint; r home_requests; sid uuid; me uuid := require_user();
begin
  if not home_chat_allowed(p_request) then raise exception 'الشات بيتفتح بعد ما الزبون يختار العرض.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_body, ''))) = 0 then raise exception 'اكتب رسالة.' using errcode = 'P0001'; end if;
  insert into home_messages (request_id, sender, body) values (p_request, me, left(trim(p_body), 1000)) returning id into mid;
  select * into r from home_requests where id = p_request;
  select shop_id into sid from home_offers where id = r.chosen_offer;
  if me = r.customer_id then
    perform notify_user((select owner_id from shops where id = sid), sid, 'bell', 'رسالة من الزبون', 'افتح رسايل الزيارة عشان تشوفها.');
  else
    perform notify_user(r.customer_id, sid, 'bell', 'رسالة من الحلاق', 'افتح رسايل الزيارة عشان تشوفها.');
  end if;
  return mid;
end $$;
