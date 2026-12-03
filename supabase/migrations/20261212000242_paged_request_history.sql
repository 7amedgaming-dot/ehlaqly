-- R10.14: paged staff history. Keep shop_request_log for previously deployed clients.
create index if not exists tickets_app_history on tickets (shop_id, requested_at desc)
where source = 'app' and group_id is not null;

create function shop_request_history(
  p_shop uuid, p_days integer default 30, p_query text default '',
  p_statuses text[] default '{}', p_service text default null, p_barber uuid default null,
  p_before timestamptz default null, p_before_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare normalized text := lower(left(trim(coalesce(p_query, '')), 60));
        digits text := regexp_replace(normalized, '[^0-9]', '', 'g');
begin
  perform require_staff(p_shop);
  if (p_before is null) <> (p_before_id is null) then raise exception 'بيانات الصفحة ناقصة.'; end if;

  return (
    with history as (
      select t.group_id, t.group_index, t.name, t.phone, t.requested_at, t.scheduled_at, t.price, t.status,
        t.services, t.preferred_chair_id, t.chair_id
      from tickets t
      where t.shop_id = p_shop and t.source = 'app' and t.group_id is not null
        and t.requested_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
    ), grouped as (
      select h.group_id as request_id, min(h.requested_at) as requested_at, min(h.scheduled_at) as scheduled_at,
        (array_agg(h.name order by h.group_index))[1] as name,
        (array_agg(h.status order by h.group_index))[1] as status,
        count(*) as people, sum(h.price) as price
      from history h
      group by h.group_id
      having (normalized = '' or bool_or(strpos(lower(h.name), normalized) > 0 or
        (digits <> '' and strpos(regexp_replace(coalesce(h.phone, ''), '[^0-9]', '', 'g'), digits) > 0)))
        and (p_service is null or bool_or(p_service = any(h.services)))
        and (p_barber is null or bool_or(p_barber = h.preferred_chair_id or p_barber = h.chair_id))
    ), page as (
      select * from grouped g
      where (coalesce(cardinality(p_statuses), 0) = 0 or g.status = any(p_statuses))
        and (p_before is null or (g.requested_at, g.request_id) < (p_before, p_before_id))
      order by g.requested_at desc, g.request_id desc
      limit 51
    ), rows as (
      select * from page order by requested_at desc, request_id desc limit 50
    ), recorded_services as (
      select distinct service.key from history h cross join lateral unnest(h.services) as service(key)
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.requested_at desc,r.request_id desc) from rows r), '[]'),
      'hasMore', (select count(*) > 50 from page),
      'services', coalesce((select jsonb_agg(key order by key) from recorded_services), '[]'),
      'barbers', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.barber_name) order by c.position, c.id)
        from chairs c where c.shop_id = p_shop), '[]')
    )
  );
end $$;

revoke all on function shop_request_history(uuid, integer, text, text[], text, uuid, timestamptz, uuid) from public, anon;
grant execute on function shop_request_history(uuid, integer, text, text[], text, uuid, timestamptz, uuid) to authenticated;
