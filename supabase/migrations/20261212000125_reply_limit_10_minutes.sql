-- Every booking request gets the same 10 minutes for the shop to answer (owner's master plan R10.7 / C-16).
-- Before: 10 minutes for «now», but up to an hour for an appointment. An appointment request still also
-- closes 15 minutes before its time if nobody answered. Copied from the live version
-- (20261119000000_appointments); only the expiry condition changes.

/**
 * Every minute: close unanswered requests (10 minutes for every request; a future time also
 * closes 15 minutes before it), and move confirmed appointments that are 15 minutes away
 * to the front of the live queue with their numbers.
 */
create or replace function requests_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; t record; no_ int; front int; nos int[];
begin
  for r in
    select group_id, min(customer_id::text)::uuid as cust, min(shop_id::text)::uuid as sid from tickets
    where status = 'requested'
      and ((scheduled_at is null and requested_at < now() - interval '10 minutes')
        or (scheduled_at is not null and (requested_at < now() - interval '10 minutes' or scheduled_at < now() + interval '15 minutes')))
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

do $$
begin
  revoke all on function requests_tick() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function requests_tick() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function requests_tick() from authenticated; end if;
end $$;
