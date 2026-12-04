-- Retry keys for staff bookings. Legacy clients keep the original RPC contract.
create table desk_booking_requests (
  shop_id uuid not null references shops(id) on delete cascade,
  request_key text not null check (length(request_key) between 8 and 64),
  actor uuid not null references profiles(id) on delete cascade,
  payload_hash bytea not null,
  result jsonb not null,
  primary key (shop_id, actor, request_key)
);

alter table desk_booking_requests enable row level security;
revoke all on desk_booking_requests from public, anon, authenticated;

-- Both legacy and new desk clients use the same duration-aware capacity and chair check.
create or replace function shop_desk_book(p_shop uuid, p_name text, p_phone text, p_services text[],
                                          p_at timestamptz default null, p_pref_chair uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s shops; k text; dur int := 0; price int := 0; t tickets; no_ int; slot timestamptz; slot_end timestamptz; cap int;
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
    dur := dur + svc_minutes(p_shop, k);
    price := price + svc_price(s, k);
  end loop;
  if dur = 0 then dur := 30; end if;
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
    slot_end := slot + make_interval(mins => appt_minutes(dur));
    if appt_load(p_shop, slot, slot_end) >= cap then
      raise exception 'الميعاد ده اتملى. اختار ميعاد تاني.' using errcode = 'P0001', hint = 'slot_full';
    end if;
    if p_pref_chair is not null and exists (
      select 1 from tickets b where b.shop_id = p_shop and coalesce(b.chair_id, b.preferred_chair_id) = p_pref_chair
        and b.status in ('requested', 'booked', 'queued', 'called', 'serving')
        and b.scheduled_at < slot_end
        and b.scheduled_at + make_interval(mins => appt_minutes(b.duration_min)) > slot
    ) then
      raise exception 'الحلاق ده عنده حجز في الميعاد ده.' using errcode = 'P0001', hint = 'slot_full';
    end if;
    insert into tickets (shop_id, group_id, group_index, group_size, no, name, phone, source, services, duration_min, price,
                         preferred_chair_id, queue_pos, checked_in, status, requested_at, responded_at, scheduled_at)
    values (p_shop, gen_random_uuid(), 1, 1, null, nm, ph, 'walk_in', p_services, dur, price, p_pref_chair, null, false,
            'booked', now(), now(), slot)
    returning * into t;
  end if;
  return jsonb_build_object('id', t.id, 'no', t.no, 'status', t.status, 'scheduled_at', t.scheduled_at);
end $$;

create function shop_desk_book_retryable(
  p_shop uuid, p_request_id text, p_name text, p_phone text, p_services text[],
  p_at timestamptz default null, p_pref_chair uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  who uuid := require_user(); prior desk_booking_requests; booked jsonb;
  payload bytea := sha256(convert_to(jsonb_build_array(btrim(p_name), regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'),
                                                       p_services, extract(epoch from p_at), p_pref_chair)::text, 'UTF8'));
begin
  perform require_staff(p_shop);
  perform require_feature(p_shop, 'queue');
  if p_request_id is null or p_request_id !~ '^[a-zA-Z0-9_-]{8,64}$' then
    raise exception 'رقم محاولة الحجز مش مظبوط.' using errcode = '22023';
  end if;
  perform lock_shop(p_shop);
  select * into prior from desk_booking_requests where shop_id = p_shop and actor = who and request_key = p_request_id;
  if found then
    if prior.payload_hash <> payload then
      raise exception 'الحجز ده اتقدم قبل كده ببيانات مختلفة.' using errcode = 'P0001', hint = 'request_changed';
    end if;
    return prior.result;
  end if;
  booked := shop_desk_book(p_shop, p_name, p_phone, p_services, p_at, p_pref_chair);
  insert into desk_booking_requests (shop_id, request_key, actor, payload_hash, result)
  values (p_shop, p_request_id, who, payload, booked);
  return booked;
end $$;

revoke all on function shop_desk_book_retryable(uuid,text,text,text,text[],timestamptz,uuid) from public, anon;
grant execute on function shop_desk_book_retryable(uuid,text,text,text,text[],timestamptz,uuid) to authenticated;
