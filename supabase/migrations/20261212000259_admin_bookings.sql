-- R25.1: operational booking history for platform staff with explicit support access.
create index tickets_admin_recent on tickets (created_at desc, id desc);

create or replace function platform_role_perms(p_role text) returns text[]
language sql immutable set search_path = public as $$
  select case p_role
    when 'super_admin' then array['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'platform', 'support.tickets', 'bookings.read']
    when 'admin'       then array['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'support.tickets', 'bookings.read']
    when 'support'     then array['stats', 'shops.read', 'accounts.read', 'moderation', 'support.tickets', 'bookings.read']
    when 'accountant'  then array['stats', 'shops.read', 'payments', 'books', 'plans.read']
    when 'marketing'   then array['stats', 'shops.read', 'coupons', 'listings', 'plans.read']
    else '{}'::text[] end
$$;

create function admin_bookings(
  p_status text default null, p_reference uuid default null,
  p_before_at timestamptz default null, p_before_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'طلب الصفحة مش مظبوط.' using errcode = '22023';
  end if;
  return (
    with page as (
      select t.id, t.group_id, t.no, s.name as shop, t.source, t.status, t.created_at, t.scheduled_at
      from tickets t join shops s on s.id = t.shop_id
      where (p_status is null or t.status = p_status)
        and (p_reference is null or t.id = p_reference or t.group_id = p_reference)
        and (p_before_at is null or (t.created_at, t.id) < (p_before_at, p_before_id))
      order by t.created_at desc, t.id desc
      limit 51
    )
    select jsonb_build_object(
      'items', (select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id desc), '[]'::jsonb)
                from (select * from page order by created_at desc, id desc limit 50) p),
      'hasMore', (select count(*) > 50 from page)
    )
  );
end $$;

revoke all on function admin_bookings(text,uuid,timestamptz,uuid) from public, anon;
grant execute on function admin_bookings(text,uuid,timestamptz,uuid) to authenticated;

create function admin_customers(p_query text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := left(btrim(coalesce(p_query, '')), 80);
begin
  if not platform_can('accounts.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if length(q) < 3 then return '[]'::jsonb; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc, c.id desc), '[]'::jsonb)
    from (
      select p.id, p.full_name as name, nullif(right(p.phone, 4), '') as phone_last4, p.phone_verified, p.created_at
      from profiles p
      where p.role = 'customer' and p.deleted_at is null
        and (p.id::text = lower(q)
             or (q ~ '^\+?[0-9 -]+$' and length(regexp_replace(q, '[^0-9]', '', 'g')) >= 8
                 and booking_phone_key(p.phone) = booking_phone_key(regexp_replace(q, '[ -]', '', 'g')))
             or strpos(lower(p.full_name), lower(q)) > 0)
      order by p.created_at desc, p.id desc
      limit 30
    ) c
  );
end $$;

revoke all on function admin_customers(text) from public, anon;
grant execute on function admin_customers(text) to authenticated;
