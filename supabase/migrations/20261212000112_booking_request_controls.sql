-- The desk and the expiry worker use the same deadline calculation.
create function booking_request_deadline(p_requested timestamptz, p_scheduled timestamptz) returns timestamptz
language sql immutable as $$
  select case when p_scheduled is null then p_requested + interval '10 minutes'
    else least(p_requested + interval '1 hour', p_scheduled - interval '15 minutes') end
$$;

create table shop_reject_reasons (
  shop_id uuid not null references shops(id) on delete cascade,
  reason text not null check (length(reason) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (shop_id, reason)
);
alter table shop_reject_reasons enable row level security;

create function shop_reject_reasons_get(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((select jsonb_agg(reason order by created_at, reason) from shop_reject_reasons where shop_id = p_shop), '[]'::jsonb);
end $$;

create function shop_reject_reason_set(p_shop uuid, p_reason text, p_keep boolean) returns void
language plpgsql security definer set search_path = public as $$
declare reason_ text := trim(coalesce(p_reason, ''));
begin
  perform require_owner(p_shop);
  perform 1 from shops where id = p_shop for update;
  if length(reason_) not between 1 and 100 then
    raise exception 'اكتب سبب لحد ١٠٠ حرف.' using errcode = 'P0001';
  end if;
  if not coalesce(p_keep, false) then
    delete from shop_reject_reasons where shop_id = p_shop and reason = reason_;
    return;
  end if;
  if exists (select 1 from shop_reject_reasons where shop_id = p_shop and reason = reason_) then return; end if;
  if (select count(*) from shop_reject_reasons where shop_id = p_shop) >= 10 then
    raise exception 'ممكن تحفظ لحد ١٠ أسباب.' using errcode = 'P0001';
  end if;
  insert into shop_reject_reasons(shop_id, reason) values (p_shop, reason_);
end $$;

-- An offer is attached to the lead ticket, so deleting the booking also deletes the offer.
create table booking_time_offers (
  group_id uuid primary key,
  ticket_id uuid not null references tickets(id) on delete cascade,
  proposed_at timestamptz not null
);
alter table booking_time_offers enable row level security;

create function booking_offer_validate(p_request uuid, p_at timestamptz) returns void
language plpgsql stable security definer set search_path = public as $$
declare sid uuid; people int; duration int; original timestamptz; requested timestamptz; cap int;
begin
  select min(shop_id::text)::uuid, count(*)::int, max(duration_min), min(scheduled_at), min(requested_at)
  into sid, people, duration, original, requested
  from tickets where group_id = p_request and status = 'requested';
  if sid is null or booking_request_deadline(requested, original) <= now() then
    raise exception 'الطلب ده مبقاش متاح.' using errcode = 'P0001';
  end if;
  if p_at is null or p_at < now() + interval '30 minutes' or p_at > now() + interval '14 days'
     or not shop_bookable(sid) or not shop_open_at(sid, p_at) then
    raise exception 'اختار ميعاد متاح جوه ساعات المحل.' using errcode = 'P0001';
  end if;
  select greatest(count(*), 1)::int into cap from chairs where shop_id = sid;
  if appt_load(sid, p_at, p_at + make_interval(mins => appt_minutes(duration)), p_request) + people > cap then
    raise exception 'الميعاد ده اتملى. اختار ساعة تانية.' using errcode = 'P0001', hint = 'slot_full';
  end if;
end $$;

create function shop_offer_booking_time(p_request uuid, p_at timestamp) returns void
language plpgsql security definer set search_path = public as $$
declare lead tickets; at_ timestamptz := appt_start(p_at at time zone 'Africa/Cairo');
begin
  select * into lead from tickets where group_id = p_request and status = 'requested' order by group_index limit 1;
  if lead.id is null then raise exception 'الطلب ده مبقاش متاح.' using errcode = 'P0001'; end if;
  perform require_staff(lead.shop_id);
  perform lock_shop(lead.shop_id);
  perform 1 from tickets where group_id = p_request order by group_index for update;
  perform booking_offer_validate(p_request, at_);
  insert into booking_time_offers(group_id, ticket_id, proposed_at) values (p_request, lead.id, at_)
  on conflict (group_id) do update set proposed_at = excluded.proposed_at;
  perform notify_user(lead.customer_id, lead.shop_id, 'bell', 'المحل اقترح ميعاد تاني', 'افتح طلبك وراجع الميعاد الجديد.');
end $$;

create function my_booking_time_offer(p_request uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select o.proposed_at from booking_time_offers o join tickets t on t.id = o.ticket_id
  where o.group_id = p_request and t.customer_id = auth.uid() and t.status = 'requested'
    and booking_request_deadline(t.requested_at, t.scheduled_at) > now()
$$;

create function my_booking_time_reply(p_request uuid, p_at timestamptz, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid; at_ timestamptz;
begin
  select shop_id into sid from tickets
  where group_id = p_request and customer_id = auth.uid() and status = 'requested' limit 1;
  if sid is null then raise exception 'الطلب ده مبقاش متاح.' using errcode = 'P0001'; end if;
  perform lock_shop(sid);
  perform 1 from tickets where group_id = p_request order by group_index for update;
  select my_booking_time_offer(p_request) into at_;
  if at_ is null or at_ is distinct from p_at then
    raise exception 'المحل غيّر الميعاد. افتح الطلب تاني.' using errcode = 'P0001';
  end if;
  if coalesce(p_accept, false) then
    perform booking_offer_validate(p_request, at_);
    update tickets set scheduled_at = at_ where group_id = p_request and customer_id = auth.uid() and status = 'requested';
    perform accept_request(p_request);
  else
    perform notify_user((select owner_id from shops where id = sid), sid, 'info',
      'الزبون رفض الميعاد الجديد', 'الطلب الأصلي لسه مستني ردك.');
  end if;
  delete from booking_time_offers where group_id = p_request;
end $$;

create or replace function shop_requests(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(r order by r->>'requested_at') from (
      select jsonb_build_object('request_id', t.group_id, 'name', min(p.full_name), 'people', count(*),
                                'requested_at', min(t.requested_at), 'scheduled_at', min(t.scheduled_at),
                                'expires_at', booking_request_deadline(min(t.requested_at), min(t.scheduled_at)),
                                'proposed_at', (select proposed_at from booking_time_offers o where o.group_id = t.group_id),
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

create or replace function requests_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; t record; no_ int; front int; nos int[];
begin
  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'requested'
      and booking_request_deadline(requested_at, scheduled_at) <= now()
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
    perform notify_user(r.cust, r.sid, 'bell', 'ميعادك قرّب',
      format('رقمك %s. اتحرك على المحل دلوقتي.', array_to_string(array(select '#' || x from unnest(nos) x), ' و')));
    perform settle_shop(r.sid, now());
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function booking_request_deadline(timestamptz,timestamptz), shop_reject_reasons_get(uuid),
  shop_reject_reason_set(uuid,text,boolean), booking_offer_validate(uuid,timestamptz), shop_offer_booking_time(uuid,timestamp),
  my_booking_time_offer(uuid), my_booking_time_reply(uuid,timestamptz,boolean) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function shop_reject_reasons_get(uuid), shop_reject_reason_set(uuid,text,boolean), shop_offer_booking_time(uuid,timestamp),
      my_booking_time_offer(uuid), my_booking_time_reply(uuid,timestamptz,boolean) to authenticated;
  end if;
end $$;
