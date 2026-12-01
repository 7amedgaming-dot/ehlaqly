-- «سجل الطلبات» (owner's master plan §6–§7): the shop's past platform booking requests, newest first, with how each
-- one ended (accepted / done / rejected / expired / cancelled / no-show). Staff only. A booking is one row per group.
-- The customer's phone shows only for bookings of this shop (the staff already see it on the live request).

create or replace function shop_request_log(p_shop uuid, p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(r order by r->>'requested_at' desc) from (
      select jsonb_build_object(
        'request_id', t.group_id,
        'name', (array_agg(t.name order by t.group_index))[1],
        'phone', (array_agg(t.phone order by t.group_index))[1],
        'people', count(*),
        'requested_at', min(t.requested_at),
        'scheduled_at', min(t.scheduled_at),
        'price', sum(t.price),
        'status', (array_agg(t.status order by t.group_index))[1]) as r
      from tickets t
      where t.shop_id = p_shop and t.source = 'app' and t.group_id is not null
        and t.requested_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
      group by t.group_id
      order by min(t.requested_at) desc
      limit 300) x), '[]'::jsonb);
end $$;

do $$
begin
  revoke all on function shop_request_log(uuid, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function shop_request_log(uuid, int) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function shop_request_log(uuid, int) to authenticated; end if;
end $$;
