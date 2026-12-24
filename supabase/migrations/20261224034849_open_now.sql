-- Admin 4.0 (4.2أ): how many devices have Ehlaqly open now, by kind. Counts only (owner decision 2026-12-24): the
-- browser itself knows whether it was counted in these five minutes, so no id, IP, account, page or place is stored.
-- Written only by the server route /api/open (service role, rate limited per IP there).
create table public.open_now (
  slot timestamptz not null,   -- the start of the five minutes
  kind text not null check (kind in ('customer', 'barber', 'visitor')),
  n integer not null default 0 check (n >= 0),
  primary key (slot, kind)
);
alter table public.open_now enable row level security;
revoke all on public.open_now from public, anon, authenticated;

create function public.open_now_count(p_kind text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from open_now where slot < now() - interval '1 day';   -- «now» needs no history
  insert into open_now as o (slot, kind, n) values (date_bin('5 minutes', now(), 'epoch'), p_kind, 1)
  on conflict (slot, kind) do update set n = o.n + 1;
end $$;
revoke all on function public.open_now_count(text) from public, anon, authenticated;
grant execute on function public.open_now_count(text) to service_role;

-- «open» is the last five minutes that are over, because the running ones are still filling up.
-- It is null («غير متاح») when nothing at all was counted in the last hour: a stopped counter must not look like 0 people.
create function public.admin_live_now() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_slot timestamptz := date_bin('5 minutes', now(), 'epoch') - interval '5 minutes';
  v_hour timestamptz := now() - interval '1 hour';
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object(
    'until', v_slot + interval '5 minutes',
    'open', case when exists (select 1 from open_now where slot > v_hour and slot <= v_slot) then (
      select jsonb_build_object(
        'customers', coalesce(sum(n) filter (where kind = 'customer'), 0)::int,
        'barbers', coalesce(sum(n) filter (where kind = 'barber'), 0)::int,
        'visitors', coalesce(sum(n) filter (where kind = 'visitor'), 0)::int)
      from open_now where slot = v_slot) end,
    'hour', jsonb_build_object(
      'bookings', (select count(*)::int from tickets t where t.source = 'app' and t.created_at > v_hour and not is_test_shop(t.shop_id)),
      'finished', (select count(*)::int from tickets t where t.finished_at > v_hour and t.status in ('done', 'paid') and not is_test_shop(t.shop_id)),
      'customers', (select count(*)::int from profiles p where p.role = 'customer' and p.created_at > v_hour and p.deleted_at is null and not is_test_profile(p.id)),
      'shops', (select count(*)::int from shops s where s.created_at > v_hour and s.deleted_at is null and not is_test_shop(s.id))));
end $$;
revoke all on function public.admin_live_now() from public, anon;
grant execute on function public.admin_live_now() to authenticated;
