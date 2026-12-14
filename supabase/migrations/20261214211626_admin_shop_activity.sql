-- A3.8 part 1 (Admin 3.0): the shop's 360° panel shows its latest bookings, reviews, follow-up notes and audit trail.
-- One read-only RPC. Needs shops.read; each part is filled only for a team member allowed to read it elsewhere
-- (bookings.read, moderation, audit.read) and is null otherwise, so the panel never shows more than the sections do.
create or replace function admin_shop_activity(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not exists (select 1 from shops where id = p_shop) then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'bookings', case when platform_can('bookings.read') then (
      select coalesce(jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id desc), '[]'::jsonb) from (
        select t.id, t.group_id, t.booking_no, t.no, t.source, t.status, t.created_at, t.scheduled_at, c.barber_name as barber
        from tickets t left join chairs c on c.id = coalesce(t.chair_id, t.preferred_chair_id)
        where t.shop_id = p_shop order by t.created_at desc, t.id desc limit 20) b) end,
    'reviews', case when platform_can('moderation') then (
      select coalesce(jsonb_agg(to_jsonb(r) order by r.at desc), '[]'::jsonb) from (
        select r.ticket_id, r.stars, r.comment, r.reply, r.hidden, r.created_at as at,
               coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون') as name
        from reviews r left join profiles p on p.id = r.customer_id
        where r.shop_id = p_shop order by r.created_at desc limit 20) r) end,
    'notes', (
      select coalesce(jsonb_agg(to_jsonb(n) order by n.at desc), '[]'::jsonb) from (
        select n.id, n.kind, n.outcome, n.body, n.created_at as at, coalesce(p.full_name, '') as by
        from shop_crm_notes n left join profiles p on p.id = n.author
        where n.shop_id = p_shop order by n.created_at desc limit 20) n),
    -- shortcut: matches the shop's own row and rows that carry its shop_id, without an index; fine at today's log size, add one if it grows.
    'audit', case when platform_can('audit.read') then (
      select coalesce(jsonb_agg(to_jsonb(a) order by a.id desc), '[]'::jsonb) from (
        select l.id, l.at, l.action, l.target_table, coalesce(p.full_name, '') as actor_name
        from platform_audit_log l left join profiles p on p.id = l.actor
        where l.target_id = p_shop::text or l.after ->> 'shop_id' = p_shop::text or l.before ->> 'shop_id' = p_shop::text
        order by l.id desc limit 30) a) end
  );
end $$;

revoke all on function admin_shop_activity(uuid) from public, anon;
grant execute on function admin_shop_activity(uuid) to authenticated;
