-- Phase 07, R11.8 part 1: auto close with the working hours, with manual control, and a warning on open items.
--   * shops.auto_close (owner's choice, off by default): the shop stops taking requests (is_open = false) when its
--     hours end and takes them again when its hours start (shop_open_at: weekly hours and special days).
--   * Manual control: the tick acts only when the hours change state (shops.hours_open_seen), so the owner may open
--     after hours or close during the day and the shop stays that way until the next change of hours.
--   * shop_open_items(shop): what is still open (requests, people waiting or being served, today's appointments,
--     an open cash shift). The desk shows it before a manual close; the tick sends it to the owner on an auto close.
-- Closing only stops new requests; people already in the queue keep their turn (as with a manual close).
-- Part 2 (the queue closing while the wait is over «أقصى انتظار») comes in its own PR.

alter table shops add column if not exists auto_close boolean not null default false;
alter table shops add column if not exists hours_open_seen boolean;

/** Internal: what is still open in a shop right now. */
create or replace function open_items_of(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'requests', (select count(*)::int from tickets where shop_id = p_shop and status = 'requested'),
    'waiting', (select count(*)::int from tickets where shop_id = p_shop and status in ('queued', 'called')),
    'serving', (select count(*)::int from tickets where shop_id = p_shop and status = 'serving'),
    'appointments', (select count(*)::int from tickets where shop_id = p_shop and status = 'booked'
                       and (scheduled_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date),
    'open_shift', exists (select 1 from acc_shifts where shop_id = p_shop and closed_at is null))
$$;

/** What is still open, shown before closing the shop (staff only). */
create or replace function shop_open_items(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return open_items_of(p_shop);
end $$;

/** The owner switches auto close with the hours on or off. */
create or replace function shop_auto_close_set(p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  update shops set auto_close = coalesce(p_on, false), hours_open_seen = shop_open_at(p_shop, now()) where id = p_shop;
end $$;

/** Every minute: shops with auto close follow a change of their hours. */
create or replace function shops_hours_tick() returns int
language plpgsql security definer set search_path = public as $$
declare s record; now_open boolean; items jsonb; busy int; n int := 0;
begin
  for s in select id, owner_id, hours_open_seen from shops
           where auto_close and deleted_at is null and branch_status = 'active' for update skip locked loop
    now_open := shop_open_at(s.id, now());
    if s.hours_open_seen is null or s.hours_open_seen = now_open then
      if s.hours_open_seen is null then update shops set hours_open_seen = now_open where id = s.id; end if;
      continue;
    end if;
    update shops set is_open = now_open, hours_open_seen = now_open where id = s.id;
    n := n + 1;
    if not now_open then
      items := open_items_of(s.id);
      busy := (items->>'requests')::int + (items->>'waiting')::int + (items->>'serving')::int + (items->>'appointments')::int;
      perform notify_user(s.owner_id, s.id, 'info', 'المحل اتقفل للطلبات',
        case when busy > 0 or (items->>'open_shift')::boolean
             then format('مواعيد الشغل خلصت. لسه فيه: %s طلب، %s في الدور، %s بيحلق، %s ميعاد النهارده%s. الدور الحالي مكمّل.',
                         items->>'requests', items->>'waiting', items->>'serving', items->>'appointments',
                         case when (items->>'open_shift')::boolean then '، والوردية لسه مفتوحة' else '' end)
             else 'مواعيد الشغل خلصت. تقدر تفتح تاني من الشاشة.' end);
    end if;
  end loop;
  return n;
end $$;

do $$ begin
  revoke all on function open_items_of(uuid), shops_hours_tick() from public;
  revoke all on function shop_open_items(uuid), shop_auto_close_set(uuid, boolean) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function open_items_of(uuid), shops_hours_tick(), shop_open_items(uuid), shop_auto_close_set(uuid, boolean) from anon;
    revoke all on function open_items_of(uuid), shops_hours_tick() from authenticated;
    grant execute on function shop_open_items(uuid), shop_auto_close_set(uuid, boolean) to authenticated;
    execute 'grant select (auto_close) on public.shops to anon, authenticated';
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-hours', '* * * * *', 'select public.shops_hours_tick()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-hours')
    $q$;
  end if;
end $$;
