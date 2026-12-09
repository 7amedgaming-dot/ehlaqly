-- Booking without an account («دخول سريع»), owner's decision 2026-12-09:
--  1. A guest books only after a WhatsApp code confirms the number (once per device: the mark stays on
--     the guest). The admin switch «guest_booking_code_off» lets guests book without the code while the
--     code sender is down.
--  2. One person, one account: when a number is proven, the guests that proved the same number are
--     merged into the account that proves it (bookings, favourites, chats, notifications…), and the
--     server then deletes the guest's sign-in. merge_guest_account moves the rows; it is server only.

insert into feature_flags (key, enabled, note)
values ('guest_booking_code_off', false, 'الحجز من غير حساب من غير كود واتساب (شغّله بس لو الأكواد واقفة)')
on conflict (key) do nothing;

-- live version: 20261212000114_launch_booking_and_staff_guards.sql, plus the code check (hint phone_unverified)
create or replace function enforce_guest_booking_limits(p_shop uuid, p_phone text, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare ph text := booking_phone_key(p_phone); pending_limit int;
begin
  if not is_anonymous() then return; end if;
  if not flag_on('guest_booking_code_off')
     and not exists (select 1 from profiles where id = auth.uid() and phone_verified) then
    raise exception 'أكّد رقمك بكود على واتساب الأول.' using errcode = 'P0001', hint = 'phone_unverified';
  end if;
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

/**
 * Server only: move everything a guest (anonymous sign-in) has to another account of the same person,
 * then clear the guest's number. The caller deletes the guest's sign-in afterwards. Rows that would
 * clash with the target's own (the same favourite, a second referral…) keep the target's.
 */
create or replace function merge_guest_account(p_guest uuid, p_into uuid) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare g profiles; t profiles; moved int;
begin
  if p_guest is null or p_into is null or p_guest = p_into then raise exception 'merge: bad ids'; end if;
  if not coalesce((select (to_jsonb(u)->>'is_anonymous')::boolean from auth.users u where u.id = p_guest), false) then
    raise exception 'merge: % is not a guest', p_guest;
  end if;
  -- lock both in a fixed order
  perform 1 from profiles where id in (p_guest, p_into) order by id for update;
  select * into g from profiles where id = p_guest;
  select * into t from profiles where id = p_into;
  if g.id is null or t.id is null or t.deleted_at is not null then raise exception 'merge: missing profile'; end if;

  update tickets set customer_id = p_into where customer_id = p_guest;
  get diagnostics moved = row_count;
  update reviews set customer_id = p_into where customer_id = p_guest;
  update booking_requests set customer_id = p_into where customer_id = p_guest;
  update booking_shares set customer_id = p_into where customer_id = p_guest;
  update booking_messages set sender = p_into where sender = p_guest;
  delete from booking_message_reads r where r.reader = p_guest
    and exists (select 1 from booking_message_reads x where x.reader = p_into and x.group_id = r.group_id);
  update booking_message_reads set reader = p_into where reader = p_guest;

  delete from favorites f where f.customer_id = p_guest and exists (select 1 from favorites x where x.customer_id = p_into
    and x.shop_id = f.shop_id and x.chair_id is not distinct from f.chair_id);
  update favorites set customer_id = p_into where customer_id = p_guest;
  if exists (select 1 from referrals where customer_id = p_into) then delete from referrals where customer_id = p_guest;
  else update referrals set customer_id = p_into where customer_id = p_guest; end if;

  update notifications set user_id = p_into where user_id = p_guest;
  update push_subs set user_id = p_into where user_id = p_guest;
  update push_tokens set user_id = p_into where user_id = p_guest;
  delete from user_settings where user_id = p_guest;

  -- a shop that blocked the guest blocks the person; the person's own blocks and reports go with them
  delete from shop_customer_blocks b where b.customer_id = p_guest
    and exists (select 1 from shop_customer_blocks x where x.customer_id = p_into and x.shop_id = b.shop_id);
  update shop_customer_blocks set customer_id = p_into where customer_id = p_guest;
  delete from safety_blocks where (blocker = p_guest and blocked = p_into) or (blocker = p_into and blocked = p_guest);
  delete from safety_blocks b where b.blocker = p_guest
    and exists (select 1 from safety_blocks x where x.blocker = p_into and x.blocked = b.blocked);
  update safety_blocks set blocker = p_into where blocker = p_guest;
  delete from safety_blocks b where b.blocked = p_guest
    and exists (select 1 from safety_blocks x where x.blocked = p_into and x.blocker = b.blocker);
  update safety_blocks set blocked = p_into where blocked = p_guest;
  delete from safety_reports r where r.reporter = p_guest and exists (select 1 from safety_reports x
    where x.reporter = p_into and x.kind = r.kind and x.content_id = r.content_id);
  update safety_reports set reporter = p_into where reporter = p_guest;
  update support_tickets s set requester = p_into where s.requester = p_guest
    and not exists (select 1 from support_tickets x where x.requester = p_into and x.request_key = s.request_key);
  update home_requests set customer_id = p_into where customer_id = p_guest;
  update home_messages set sender = p_into where sender = p_guest;
  delete from account_deletion_requests where user_id = p_guest;

  update profiles set points = points + g.points, visits = visits + g.visits, no_shows = no_shows + g.no_shows
  where id = p_into;
  update profiles set phone = null, phone_verified = false where id = p_guest;
  return jsonb_build_object('tickets', moved);
end $$;

do $$ begin
  revoke all on function merge_guest_account(uuid, uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function merge_guest_account(uuid, uuid) from anon, authenticated;
    grant execute on function merge_guest_account(uuid, uuid) to service_role;
  end if;
end $$;
