-- Staff access is granted by the shop owner after the applicant uses a valid code.
create table shop_join_requests (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  applicant_id uuid not null references profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (shop_id, applicant_id)
);
create index shop_join_requests_applicant on shop_join_requests (applicant_id, created_at desc);
alter table shop_join_requests enable row level security;

-- Existing ten-character codes work until the owner rotates them.
create or replace function gen_invite_code() returns text
language plpgsql volatile set search_path = public as $$
declare alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; bytes bytea; code text; i int;
begin
  loop
    bytes := uuid_send(gen_random_uuid());
    code := '';
    foreach i in array array[0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12] loop
      code := code || substr(alphabet, (get_byte(bytes, i) & 31) + 1, 1);
    end loop;
    exit when not exists (select 1 from shops where invite_code = code);
  end loop;
  return code;
end $$;

create function request_shop_join(p_name text, p_phone text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); s shops; req shop_join_requests;
begin
  if is_anonymous() or not has_gmail(u) then
    raise exception 'اربط Gmail بحسابك الأول، عليه بيوصلك كود التأكيد.' using errcode = 'P0001', hint = 'gmail_required';
  end if;
  -- Return a result on failure so the attempt remains recorded in the same transaction.
  if not rate_take('staff-join:' || u, 900, 5) then return jsonb_build_object('status', 'limited'); end if;
  select * into s from shops where invite_code = upper(trim(p_code)) and deleted_at is null for update;
  if not found then return jsonb_build_object('status', 'bad_code'); end if;
  if s.owner_id = u or exists (select 1 from chairs where shop_id = s.id and profile_id = u) then
    return jsonb_build_object('status', 'member');
  end if;

  perform ensure_profile(p_name, p_phone);
  select * into req from shop_join_requests where shop_id = s.id and applicant_id = u;
  if found and (req.status = 'pending' and req.created_at > now() - interval '7 days'
    or req.status = 'rejected' and req.decided_at > now() - interval '1 day') then
    return jsonb_build_object('status', req.status, 'id', req.id);
  end if;
  if (select count(*) from shop_join_requests where shop_id = s.id and status = 'pending'
      and created_at > now() - interval '7 days') >= 30 then
    return jsonb_build_object('status', 'shop_busy');
  end if;
  insert into shop_join_requests (shop_id, applicant_id) values (s.id, u)
  on conflict (shop_id, applicant_id) do update set status = 'pending', created_at = now(), decided_at = null
  returning * into req;
  perform notify_user(s.owner_id, s.id, 'bell', 'طلب انضمام لفريق المحل', 'افتح الفريق عشان تراجع الطلب.');
  return jsonb_build_object('status', req.status, 'id', req.id);
end $$;

-- Old clients may submit a request too. The RPC never grants staff access on its own.
create or replace function join_as_worker(p_name text, p_phone text, p_code text) returns uuid
language sql security definer set search_path = public as $$
  select (request_shop_join(p_name, p_phone, p_code)->>'id')::uuid
$$;

create function my_shop_join_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'shop', s.name, 'status',
    case when r.status = 'pending' and r.created_at <= now() - interval '7 days' then 'expired' else r.status end)
    order by r.created_at desc), '[]'::jsonb)
  from (select * from shop_join_requests where applicant_id = auth.uid() order by created_at desc limit 10) r
  join shops s on s.id = r.shop_id and s.deleted_at is null
$$;

create function shop_join_pending(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if not exists (select 1 from shops where id = p_shop and owner_id = auth.uid() and deleted_at is null) then
    raise exception 'صاحب المحل بس اللي يراجع طلبات الانضمام.' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', p.full_name) order by r.created_at)
    from shop_join_requests r join profiles p on p.id = r.applicant_id
    where r.shop_id = p_shop and r.status = 'pending' and p.deleted_at is null
      and r.created_at > now() - interval '7 days'), '[]'::jsonb);
end $$;

create function shop_join_decide(p_shop uuid, p_request uuid, p_accept boolean, p_chair uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare s shops; r shop_join_requests; p profiles; chair uuid;
begin
  perform require_owner(p_shop);
  select * into s from shops where id = p_shop and owner_id = auth.uid() and deleted_at is null for update;
  if not found then raise exception 'المحل ده مش موجود.' using errcode = 'P0001'; end if;
  select * into r from shop_join_requests where id = p_request and shop_id = s.id for update;
  if not found or r.status <> 'pending' or r.created_at <= now() - interval '7 days' then
    raise exception 'طلب الانضمام ده خلص أو مش موجود.' using errcode = 'P0001';
  end if;
  if p_accept is null then raise exception 'اختار قبول أو رفض.' using errcode = 'P0001'; end if;
  if p_accept then
    select * into p from profiles where id = r.applicant_id and deleted_at is null for update;
    if not found or not has_gmail(r.applicant_id) then raise exception 'حساب الحلاق مش جاهز للانضمام.' using errcode = 'P0001'; end if;
    select id into chair from chairs where shop_id = s.id and profile_id = p.id limit 1;
    if chair is null and p_chair is not null then
      update chairs set profile_id = p.id where id = p_chair and shop_id = s.id and profile_id is null returning id into chair;
      if chair is null then raise exception 'اختار حلاق من المحل لسه من غير حساب.' using errcode = 'P0001'; end if;
    end if;
    if chair is null then
      if (select count(*) from chairs where shop_id = s.id) >= 30 then
        raise exception 'أقصى عدد ٣٠ حلاق في المحل.' using errcode = 'P0001';
      end if;
      insert into chairs (shop_id, position, barber_name, profile_id, status)
      values (s.id, (select coalesce(max(position), -1) + 1 from chairs where shop_id = s.id), p.full_name, p.id, 'off');
    end if;
    update profiles set role = 'barber' where id = p.id and role = 'customer';
  end if;
  update shop_join_requests set status = case when p_accept then 'accepted' else 'rejected' end, decided_at = now() where id = r.id;
  perform notify_user(r.applicant_id, s.id, 'bell', case when p_accept then 'المحل قبل انضمامك' else 'المحل رفض طلب الانضمام' end, s.name);
end $$;

-- Egypt's local and E.164 forms identify the same number for booking limits.
create function booking_phone_key(p_phone text) returns text
language sql immutable set search_path = public as $$
  select case when p_phone ~ '^\+201[0125][0-9]{8}$' then '0' || substr(p_phone, 4) else coalesce(p_phone, '') end
$$;

create index tickets_booking_phone_recent on tickets (booking_phone_key(phone), requested_at desc)
where source = 'app' and group_index = 1;
create index tickets_active_booking_phone on tickets (booking_phone_key(phone))
where customer_id is not null and status in ('requested', 'booked', 'queued', 'called', 'serving');
create index tickets_guest_appointments_recent on tickets (shop_id, requested_at desc)
where source = 'app' and group_index = 1 and status in ('requested', 'booked') and scheduled_at is not null;

create or replace function one_active_per_phone() returns trigger
language plpgsql security definer set search_path = public as $$
declare ph text;
begin
  if new.customer_id is null or new.status not in ('requested', 'booked', 'queued') then return new; end if;
  select booking_phone_key(phone) into ph from profiles where id = new.customer_id;
  if coalesce(ph, '') = '' then return new; end if;
  perform pg_advisory_xact_lock(hashtext('ehlaqly:booking-phone'), hashtext(ph));
  if exists (
    select 1 from tickets t
    where booking_phone_key(t.phone) = ph and t.customer_id <> new.customer_id
      and t.status in ('requested', 'booked', 'queued', 'called', 'serving')
  ) then
    raise exception 'الرقم ده عليه حجز شغال من جهاز تاني.' using errcode = 'P0001', hint = 'booking_active';
  end if;
  return new;
end $$;

create function enforce_guest_booking_limits(p_shop uuid, p_phone text, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare ph text := booking_phone_key(p_phone); pending_limit int;
begin
  if not is_anonymous() then return; end if;
  perform pg_advisory_xact_lock(hashtext('ehlaqly:booking-phone'), hashtext(ph));
  if (select count(*) from tickets where source = 'app' and group_index = 1 and booking_phone_key(phone) = ph
      and requested_at >= now() - interval '1 day') >= 8
     or (select count(*) from tickets where shop_id = p_shop and source = 'app' and group_index = 1
      and booking_phone_key(phone) = ph and requested_at >= now() - interval '1 hour') >= 3 then
    raise exception 'عملت حجوزات كتير بالرقم ده. استنى شوية وجرّب تاني.' using errcode = 'P0001', hint = 'booking_rate';
  end if;
  if p_at is null then return; end if;
  select greatest(12, count(*)::int * 4) into pending_limit from chairs where shop_id = p_shop;
  if (select count(*) from tickets t join auth.users u on u.id = t.customer_id
      where t.shop_id = p_shop and t.source = 'app' and t.group_index = 1 and t.status in ('requested', 'booked')
        and t.scheduled_at is not null and t.requested_at >= now() - interval '1 hour'
        and coalesce((to_jsonb(u)->>'is_anonymous')::boolean, false)) >= pending_limit then
    raise exception 'المحل جاله مواعيد كتير دلوقتي. جرّب بعد شوية.' using errcode = 'P0001', hint = 'booking_rate';
  end if;
end $$;

revoke all on table shop_join_requests from public;
revoke all on function request_shop_join(text, text, text), my_shop_join_requests(), shop_join_pending(uuid),
  shop_join_decide(uuid, uuid, boolean, uuid), booking_phone_key(text), enforce_guest_booking_limits(uuid, text, timestamptz) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table shop_join_requests from anon, authenticated;
    revoke all on function booking_phone_key(text), enforce_guest_booking_limits(uuid, text, timestamptz) from anon, authenticated;
    grant execute on function request_shop_join(text, text, text), my_shop_join_requests(), shop_join_pending(uuid),
      shop_join_decide(uuid, uuid, boolean, uuid) to authenticated;
  end if;
end $$;

create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10, p_request_id text default null,
                                p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}';
  prev jsonb; res jsonb; nos int[]; auto boolean := false; slot timestamptz; cap int; need int;
begin
  select * into p from profiles where id = u for update;     -- one booking at a time per customer
  if p.id is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  if coalesce(p.phone, '') = '' or length(trim(p.full_name)) < 2 then
    raise exception 'اكتب اسمك ورقم موبايلك الأول.' using errcode = 'P0001';
  end if;
  if p_request_id is not null then
    select result into prev from booking_requests where request_id = p_request_id and customer_id = u;
    if prev is not null then return prev; end if;
  end if;
  if exists (select 1 from tickets where customer_id = u and status in ('requested', 'booked', 'queued', 'called', 'serving', 'done')) then
    raise exception 'عندك حجز شغال بالفعل.' using errcode = 'P0001', hint = 'booking_active';
  end if;
  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) not between 1 and 5 then
    raise exception 'عدد الأفراد من 1 لـ 5.' using errcode = 'P0001';
  end if;
  if p_mode not in ('walk', 'car') then raise exception 'طريقة المجي مش مظبوطة.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  perform enforce_guest_booking_limits(p_shop, p.phone, p_at);
  if not shop_bookable(p_shop) then raise exception 'المحل ده مش بياخد حجوزات من احلقلي دلوقتي.' using errcode = 'P0001'; end if;
  n := jsonb_array_length(p_members);
  if p_at is null then
    if not s.is_open then raise exception 'المحل مقفول دلوقتي. تقدر تختار ميعاد بعدين.' using errcode = 'P0001'; end if;
  else
    slot := appt_start(p_at);
    if slot < now() + interval '30 minutes' or slot > now() + interval '14 days' then
      raise exception 'اختار ميعاد بعد نص ساعة على الأقل، وفي خلال أسبوعين.' using errcode = 'P0001';
    end if;
    -- an appointment holds a chair for its services (30 min if none) + 5 minutes, and the shop never
    -- has more people at the same moment than chairs (the longest member's services set the length)
    select greatest(count(*), 1) into cap from chairs where shop_id = p_shop;
    select appt_minutes(max(d)) into need from (
      select (select coalesce(sum(svc_minutes(p_shop, x)), 0) from (select distinct x from jsonb_array_elements_text(mm.value) x) xs)::int as d
      from jsonb_array_elements(p_members) mm where jsonb_typeof(mm.value) = 'array') q;
    if appt_in_break(p_shop, slot, slot + make_interval(mins => need - 5)) then
      raise exception 'الميعاد ده في وقت راحة المحل. اختار ساعة تانية.' using errcode = 'P0001', hint = 'shop_break';
    end if;
    if appt_load(p_shop, slot, slot + make_interval(mins => need)) + n > cap then
      raise exception 'الميعاد ده اتملى. اختار ساعة تانية.' using errcode = 'P0001', hint = 'slot_full';
    end if;
  end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
  for m in select value from jsonb_array_elements(p_members) loop
    i := i + 1;
    -- a person may skip the services: the barber decides in the shop (30 minutes on the books, no price yet)
    if jsonb_typeof(m) <> 'array' then raise exception 'الخدمات مش مظبوطة.' using errcode = 'P0001'; end if;
    select coalesce(array_agg(distinct x), '{}') into keys from jsonb_array_elements_text(m) x;
    dur := 0; price := 0;
    foreach k in array keys loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
      dur := dur + svc_minutes(p_shop, k);
      price := price + svc_price(s, k);
    end loop;
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at, scheduled_at)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            case when dur > 0 then dur else 30 end, price, p_pref_chair, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now(), slot)
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;

  if s.auto_accept and shop_mode(p_shop) = 'system' then
    begin
      nos := accept_request(grp);
      auto := true;
    exception when others then auto := false;   -- plan full: stays a request for the barber to decide
    end;
  end if;

  if auto then
    perform notify_user(s.owner_id, p_shop, 'bell', case when slot is null then 'حجز جديد اتقبل تلقائي' else 'ميعاد جديد اتأكد تلقائي' end,
      format('%s حجز%s%s.', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end,
             case when slot is null then ' · رقم ' || array_to_string(array(select '#' || x from unnest(nos) x), ' و')
                  else ' يوم ' || to_char(slot at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI') end));
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids),
                              'status', case when slot is null then 'accepted' else 'booked' end, 'numbers', to_jsonb(nos));
  else
    perform notify_user(s.owner_id, p_shop, 'bell', case when slot is null then 'طلب حجز جديد' else 'طلب ميعاد جديد' end,
      format('%s عايز يحجز%s%s. اقبل أو ارفض من «الطلبات».', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end,
             case when slot is null then '' else ' يوم ' || to_char(slot at time zone 'Africa/Cairo', 'DD/MM الساعة HH12:MI') end));
    perform notify_user(u, p_shop, 'info', 'طلبك اتبعت للمحل', 'الطلب قيد التأكيد لحد ما الحلاق يرد. هنبلغك أول ما يرد.');
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids), 'status', 'requested');
  end if;
  if p_request_id is not null then
    insert into booking_requests (request_id, customer_id, result) values (p_request_id, u, res);
  end if;
  return res;
end $$;
