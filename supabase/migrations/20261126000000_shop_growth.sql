-- Growth tools for shops: offers to past customers, expenses and profit, per-barber numbers, the team
-- (roles, commission, attendance), «احجز تاني» reminders, a pause for repeated no-shows, replies to
-- reviews (and hiding abusive ones), and shop-to-shop referrals (one free month each).

-- ============================================================ offers to past customers
create table if not exists shop_broadcasts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  title text not null check (length(trim(title)) between 3 and 60),
  body text not null check (length(trim(body)) between 3 and 200),
  recipients int not null default 0,
  sent_by uuid references profiles (id),
  created_at timestamptz not null default now()
);
create index if not exists shop_broadcasts_shop on shop_broadcasts (shop_id, created_at desc);
alter table shop_broadcasts enable row level security;

/** Customers an offer would reach: finished a visit at the shop in the last 6 months. */
create or replace function shop_offer_audience(p_shop uuid) returns int
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return (select count(distinct customer_id) from tickets
          where shop_id = p_shop and customer_id is not null and status in ('done', 'paid') and finished_at > now() - interval '180 days');
end $$;

/** Owner sends an offer to past customers, at most once every 7 days. Returns how many it reached. */
create or replace function shop_offer_send(p_shop uuid, p_title text, p_body text) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; c uuid; last_ timestamptz;
begin
  perform require_owner(p_shop);
  if length(trim(coalesce(p_title, ''))) < 3 or length(trim(coalesce(p_body, ''))) < 3 then
    raise exception 'اكتب عنوان العرض وتفاصيله.' using errcode = 'P0001';
  end if;
  select max(created_at) into last_ from shop_broadcasts where shop_id = p_shop;
  if last_ is not null and last_ > now() - interval '7 days' then
    raise exception 'تقدر تبعت عرض واحد كل أسبوع. العرض الجاي بعد %.', to_char((last_ + interval '7 days') at time zone 'Africa/Cairo', 'DD/MM') using errcode = 'P0001';
  end if;
  for c in select distinct customer_id from tickets
           where shop_id = p_shop and customer_id is not null and status in ('done', 'paid') and finished_at > now() - interval '180 days'
  loop
    perform notify_user(c, p_shop, 'info', left(trim(p_title), 60), left(trim(p_body), 200));
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'لسه مفيش زباين خلصوا عندك عن طريق احلقلي تبعتلهم.' using errcode = 'P0001'; end if;
  insert into shop_broadcasts (shop_id, title, body, recipients, sent_by) values (p_shop, trim(p_title), trim(p_body), n, auth.uid());
  return n;
end $$;

create or replace function shop_offers(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc) from (select * from shop_broadcasts where shop_id = p_shop order by created_at desc limit 20) b), '[]'::jsonb);
end $$;

-- ============================================================ expenses and profit
create table if not exists shop_expenses (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  day date not null,
  category text not null check (category in ('rent', 'salaries', 'bills', 'supplies', 'maintenance', 'other')),
  amount int not null check (amount between 1 and 10000000),
  note text not null default '' check (length(note) <= 120),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now()
);
create index if not exists shop_expenses_shop_day on shop_expenses (shop_id, day desc);
alter table shop_expenses enable row level security;

create or replace function shop_expense_add(p_shop uuid, p_category text, p_amount int, p_note text default '', p_day date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  perform require_owner(p_shop);
  if p_category not in ('rent', 'salaries', 'bills', 'supplies', 'maintenance', 'other') then raise exception 'اختار نوع المصروف.' using errcode = 'P0001'; end if;
  if coalesce(p_amount, 0) < 1 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  insert into shop_expenses (shop_id, day, category, amount, note, created_by)
  values (p_shop, coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), p_category, p_amount, left(trim(coalesce(p_note, '')), 120), auth.uid())
  returning id into id_;
  return id_;
end $$;

create or replace function shop_expense_delete(p_expense uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e shop_expenses;
begin
  select * into e from shop_expenses where id = p_expense;
  if e.id is null then raise exception 'المصروف ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(e.shop_id);
  delete from shop_expenses where id = p_expense;
end $$;

create or replace function shop_expenses_list(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return coalesce((select jsonb_agg(to_jsonb(e) order by e.day desc, e.created_at desc) from shop_expenses e
                   where e.shop_id = p_shop and e.day between p_from and p_to), '[]'::jsonb);
end $$;

/** The report, now with expenses, profit and numbers per barber. */
create or replace function shop_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; owner_ boolean := is_shop_owner(p_shop);
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  with sales as (
    select (r.created_at at time zone 'Africa/Cairo')::date as day, r.source, r.total as amount, r.items, nullif(r.barber, '') as barber
    from receipts r
    where r.shop_id = p_shop and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
    union all
    select (t.finished_at at time zone 'Africa/Cairo')::date, case when t.source = 'app' then 'app' else 'street' end,
           coalesce(t.paid_total, t.price),
           (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'name', c.name)), '[]'::jsonb)
              from unnest(t.services) k join service_catalog c on c.key = k),
           (select ch.barber_name from chairs ch where ch.id = coalesce(t.chair_id, t.preferred_chair_id))
    from tickets t
    where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
      and (t.finished_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and not exists (select 1 from receipts r where r.ticket_id = t.id)
  ), exp as (
    select category, sum(amount)::int a from shop_expenses where shop_id = p_shop and day between p_from and p_to group by category
  )
  select jsonb_build_object(
    'customers', (select count(*) from sales),
    'income', (select coalesce(sum(amount), 0) from sales),
    'expenses', case when owner_ then (select coalesce(sum(a), 0) from exp) end,
    'profit', case when owner_ then (select coalesce(sum(amount), 0) from sales) - (select coalesce(sum(a), 0) from exp) end,
    'expense_by_category', case when owner_ then coalesce((select jsonb_object_agg(category, a) from exp), '{}'::jsonb) end,
    'no_shows', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'no_show'
                   and (coalesce(t.called_at, t.created_at) at time zone 'Africa/Cairo')::date between p_from and p_to),
    'app_bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                       and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')
                       and (t.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
    'by_source', coalesce((select jsonb_object_agg(source, jsonb_build_object('n', n, 'amount', a))
                           from (select source, count(*) n, sum(amount) a from sales group by source) x), '{}'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'n', n, 'amount', a) order by day)
                        from (select day, count(*) n, sum(amount) a from sales group by day) x), '[]'::jsonb),
    'by_barber', coalesce((select jsonb_agg(jsonb_build_object('barber', b, 'n', n, 'amount', a) order by a desc)
                           from (select coalesce(barber, 'من غير اسم') b, count(*) n, sum(amount) a from sales group by 1) x), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', n) order by n desc)
                     from (select i->>'name' as name, count(*) n from sales, jsonb_array_elements(items) i
                           group by i->>'name' order by count(*) desc limit 5) x), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- ============================================================ the team
alter table chairs add column if not exists role text not null default 'barber' check (role in ('barber', 'manager'));

create table if not exists attendance (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  chair_id uuid references chairs (id) on delete set null,
  profile_id uuid not null references profiles (id) on delete cascade,
  in_at timestamptz not null default now(),
  out_at timestamptz
);
create index if not exists attendance_shop_day on attendance (shop_id, in_at desc);
create unique index if not exists attendance_open on attendance (shop_id, profile_id) where out_at is null;
alter table attendance enable row level security;

/** Owner: the team with each barber's account, role, commission, and who is in now. */
create or replace function shop_team(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return jsonb_build_object(
    'invite_code', (select invite_code from shops where id = p_shop),
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'chair_id', c.id, 'barber', c.barber_name, 'role', c.role, 'commission_pct', c.commission_pct, 'status', c.status,
        'linked', c.profile_id is not null, 'phone', p.phone,
        'in_since', (select a.in_at from attendance a where a.shop_id = p_shop and a.profile_id = c.profile_id and a.out_at is null),
        'today_min', coalesce((select round(sum(extract(epoch from coalesce(a.out_at, now()) - a.in_at)) / 60)::int from attendance a
                               where a.shop_id = p_shop and a.profile_id = c.profile_id
                                 and (a.in_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date), 0))
        order by c.position) from chairs c left join profiles p on p.id = c.profile_id where c.shop_id = p_shop), '[]'::jsonb));
end $$;

create or replace function shop_team_set(p_chair uuid, p_role text, p_commission int) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if p_role not in ('barber', 'manager') then raise exception 'الدور مش مظبوط.' using errcode = 'P0001'; end if;
  if p_commission is null or p_commission not between 0 and 100 then raise exception 'النسبة من 0 لـ 100.' using errcode = 'P0001'; end if;
  update chairs set role = p_role, commission_pct = p_commission where id = p_chair;
end $$;

/** Owner adds a chair/barber by name, or unlinks a barber's account from a chair. */
create or replace function shop_team_add(p_shop uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  perform require_owner(p_shop);
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسم الحلاق.' using errcode = 'P0001'; end if;
  if (select count(*) from chairs where shop_id = p_shop) >= 30 then raise exception 'أقصى عدد 30 كرسي.' using errcode = 'P0001'; end if;
  insert into chairs (shop_id, position, barber_name, status)
  values (p_shop, (select coalesce(max(position), -1) + 1 from chairs where shop_id = p_shop), trim(p_name), 'off')
  returning id into id_;
  return id_;
end $$;

create or replace function shop_team_unlink(p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if c.profile_id = (select owner_id from shops where id = c.shop_id) then raise exception 'ده حساب صاحب المحل.' using errcode = 'P0001'; end if;
  update attendance set out_at = now() where shop_id = c.shop_id and profile_id = c.profile_id and out_at is null;
  update chairs set profile_id = null, role = 'barber' where id = p_chair;
end $$;

/** New invite code (the old one stops working). */
create or replace function shop_invite_reset(p_shop uuid) returns text
language plpgsql security definer set search_path = public as $$
declare code text := gen_invite_code();
begin
  perform require_owner(p_shop);
  update shops set invite_code = code where id = p_shop;
  return code;
end $$;

/** A barber checks in or out at the shop (their own attendance). */
create or replace function staff_check(p_shop uuid, p_in boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); cid uuid; open_ attendance;
begin
  perform require_staff(p_shop);
  select id into cid from chairs where shop_id = p_shop and profile_id = u limit 1;
  select * into open_ from attendance where shop_id = p_shop and profile_id = u and out_at is null;
  if p_in then
    if open_.id is null then insert into attendance (shop_id, chair_id, profile_id) values (p_shop, cid, u); end if;
  else
    if open_.id is not null then update attendance set out_at = now() where id = open_.id; end if;
  end if;
  return jsonb_build_object('in', p_in);
end $$;

create or replace function staff_me(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user();
begin
  perform require_staff(p_shop);
  return jsonb_build_object('in_since', (select in_at from attendance where shop_id = p_shop and profile_id = u and out_at is null),
                            'role', (select role from chairs where shop_id = p_shop and profile_id = u limit 1));
end $$;

-- ============================================================ «احجز تاني» and the no-show pause
alter table tickets add column if not exists rebook_nudged_at timestamptz;

/** About 3 weeks after a customer's last finished visit (and nothing booked since), suggest booking again. */
create or replace function rebook_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select distinct on (t.customer_id) t.id, t.customer_id, t.shop_id, s.name, s.slug
    from tickets t join shops s on s.id = t.shop_id
    where t.status = 'paid' and t.customer_id is not null and t.finished_at between now() - interval '22 days' and now() - interval '21 days'
      and t.rebook_nudged_at is null
      and not exists (select 1 from tickets t2 where t2.customer_id = t.customer_id and t2.created_at > t.finished_at)
    order by t.customer_id, t.finished_at desc
    limit 500
  loop
    update tickets set rebook_nudged_at = now() where id = r.id;
    perform notify_user(r.customer_id, r.shop_id, 'info', 'جه وقت الحلاقة؟', format('بقالك 3 أسابيع من آخر حلاقة في %s. احجز دورك من غير انتظار.', r.name));
    n := n + 1;
  end loop;
  return n;
end $$;

/** 3 no-shows in 30 days pause new app bookings for 7 days after the last one. */
create or replace function no_show_pause_until(p_customer uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when count(*) >= 3 then max(coalesce(called_at, created_at)) + interval '7 days' end
  from tickets where customer_id = p_customer and status = 'no_show' and coalesce(called_at, created_at) > now() - interval '30 days'
$$;

create or replace function tickets_no_show_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare until_ timestamptz;
begin
  if new.source = 'app' and new.customer_id is not null and new.status = 'requested' then
    until_ := no_show_pause_until(new.customer_id);
    if until_ is not null and until_ > now() then
      raise exception 'الحجز موقوف مؤقتًا عشان مجتش 3 مرات الشهر ده. تقدر تحجز تاني من %.',
        to_char(until_ at time zone 'Africa/Cairo', 'DD/MM') using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists tickets_no_show_guard on tickets;
create trigger tickets_no_show_guard before insert on tickets for each row execute function tickets_no_show_guard();

-- ============================================================ replies to reviews, hiding abusive ones
alter table reviews add column if not exists reply text check (reply is null or length(reply) <= 300);
alter table reviews add column if not exists replied_at timestamptz;
alter table reviews add column if not exists hidden boolean not null default false;

create or replace function shop_review_list(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((select jsonb_agg(jsonb_build_object('ticket_id', r.ticket_id, 'stars', r.stars, 'comment', r.comment, 'tags', to_jsonb(r.tags),
                     'at', r.created_at, 'reply', r.reply, 'hidden', r.hidden,
                     'name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون')) order by r.created_at desc)
                   from (select * from reviews where shop_id = p_shop order by created_at desc limit 50) r left join profiles p on p.id = r.customer_id), '[]'::jsonb);
end $$;

create or replace function shop_review_reply(p_ticket uuid, p_reply text) returns void
language plpgsql security definer set search_path = public as $$
declare r reviews;
begin
  select * into r from reviews where ticket_id = p_ticket;
  if r.ticket_id is null then raise exception 'التقييم ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(r.shop_id);
  update reviews set reply = nullif(left(trim(coalesce(p_reply, '')), 300), ''), replied_at = now() where ticket_id = p_ticket;
end $$;

/** Admin hides (or shows) an abusive or fake review; the shop's rating is recounted. */
create or replace function admin_review_hide(p_ticket uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update reviews set hidden = coalesce(p_hidden, true) where ticket_id = p_ticket returning shop_id into sid;
  update shops set rating_count = (select count(*) from reviews where shop_id = sid and not hidden),
                   rating_avg = coalesce((select round(avg(stars), 2) from reviews where shop_id = sid and not hidden), 0)
    where id = sid;
end $$;

create or replace function shop_reviews(p_shop uuid, p_limit int default 20) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
    select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'tags', to_jsonb(r.tags), 'at', r.created_at, 'reply', r.reply,
                              'name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون')) as x
    from reviews r left join profiles p on p.id = r.customer_id
    where r.shop_id = p_shop and not r.hidden
    order by r.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)) y
$$;

-- ============================================================ shop referrals: one free month each
alter table shops add column if not exists referred_by uuid references shops (id);
alter table shops add column if not exists referral_rewarded_at timestamptz;

/** The code another shop types to say «I came from you» (the referrer's slug, short and shareable). */
create or replace function shop_referral_code(p_shop uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return (select upper(substr(replace(id::text, '-', ''), 1, 8)) from shops where id = p_shop);
end $$;

create or replace function shop_apply_referral(p_shop uuid, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare ref shops; me shops;
begin
  perform require_owner(p_shop);
  select * into me from shops where id = p_shop;
  if me.referred_by is not null then raise exception 'إنت ضفت كود دعوة قبل كده.' using errcode = 'P0001'; end if;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'paid') then
    raise exception 'كود الدعوة بيتضاف قبل أول دفعة بس.' using errcode = 'P0001';
  end if;
  select * into ref from shops where upper(substr(replace(id::text, '-', ''), 1, 8)) = upper(trim(coalesce(p_code, ''))) and id <> p_shop;
  if ref.id is null then raise exception 'الكود ده مش مظبوط.' using errcode = 'P0001'; end if;
  if ref.owner_id = me.owner_id then raise exception 'مينفعش تدعي محلك نفسه.' using errcode = 'P0001'; end if;
  update shops set referred_by = ref.id where id = p_shop;
  return ref.name;
end $$;

/** When a referred shop pays for the first time, both shops get one free month. */
create or replace function referral_reward() returns trigger
language plpgsql security definer set search_path = public as $$
declare me shops;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    select * into me from shops where id = new.shop_id;
    if me.referred_by is not null and me.referral_rewarded_at is null then
      update shops set referral_rewarded_at = now() where id = me.id;
      update subscriptions set period_end = period_end + interval '1 month', updated_at = now()
        where shop_id in (me.id, me.referred_by) and status = 'active' and period_end is not null;
      update subscriptions set trial_ends_at = greatest(trial_ends_at, now()) + interval '1 month', updated_at = now()
        where shop_id = me.referred_by and status = 'trial';
      perform notify_user((select owner_id from shops where id = me.referred_by), me.referred_by, 'ok', 'كسبت شهر ببلاش',
        format('%s اشترك بكود الدعوة بتاعك. اتضافلك شهر ببلاش.', me.name));
      perform notify_user(me.owner_id, me.id, 'ok', 'كسبت شهر ببلاش', 'عشان اشتركت بكود دعوة، اتضافلك شهر ببلاش.');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists invoices_referral_reward on invoices;
create trigger invoices_referral_reward after update on invoices for each row execute function referral_reward();

-- ============================================================ grants and schedules
do $$
declare f text;
begin
  foreach f in array array['rebook_tick()', 'no_show_pause_until(uuid)', 'tickets_no_show_guard()', 'referral_reward()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  -- new chairs.role column: readable from the browser like the other chair columns
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant select (role) on public.chairs to anon, authenticated;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-rebook', '7 * * * *', 'select public.rebook_tick()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-rebook')
    $q$;
  end if;
end $$;
