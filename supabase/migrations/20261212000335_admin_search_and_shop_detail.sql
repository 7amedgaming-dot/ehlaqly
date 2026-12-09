-- Admin 2.0 §5 and §8 (owner, 2026-12-09).
-- admin_search: one box in the admin header finds shops, people, bookings, plan payments and support tickets.
--   Each group only for a platform account with that permission (the same ones the tabs use); test accounts are
--   left out like admin_shops does. Customers show the last 4 phone digits only (as admin_customers).
-- admin_shop_detail: the shop's side panel: owner, last sign-in, activity dates, team, branches, setup checklist,
--   subscription dates; its plan invoices only with «payments». No money of the shop's own sales is returned.

create or replace function admin_search(p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q text := left(btrim(coalesce(p_q, '')), 80);
  digits text := regexp_replace(left(btrim(coalesce(p_q, '')), 80), '[^0-9]', '', 'g');
  is_id boolean := left(btrim(coalesce(p_q, '')), 80) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  phone_like boolean;
  out jsonb := '{}'::jsonb;
begin
  if platform_role(auth.uid()) is null then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if length(q) < 2 then return out; end if;
  phone_like := q ~ '^\+?[0-9 -]+$' and length(digits) >= 8;

  if platform_can('shops.read') then
    out := out || jsonb_build_object('shops', coalesce((select jsonb_agg(x) from (
      select s.id, s.name, s.area, p.full_name as owner, s.deleted_at is not null as deleted
      from shops s left join profiles p on p.id = s.owner_id
      where not is_test_profile(s.owner_id)
        and ((is_id and s.id = q::uuid) or strpos(lower(s.name), lower(q)) > 0 or strpos(lower(coalesce(p.full_name, '')), lower(q)) > 0
             or (phone_like and booking_phone_key(p.phone) = booking_phone_key(regexp_replace(q, '[ -]', '', 'g'))))
      order by s.deleted_at is not null, s.created_at desc limit 8) x), '[]'::jsonb));
  end if;

  if platform_can('accounts.read') then
    out := out || jsonb_build_object('people', coalesce((select jsonb_agg(x) from (
      select p.id, p.full_name as name, p.role, nullif(right(p.phone, 4), '') as phone_last4
      from profiles p
      where p.deleted_at is null and p.role in ('customer', 'barber') and not is_test_profile(p.id)
        and ((is_id and p.id = q::uuid) or (length(q) >= 3 and strpos(lower(coalesce(p.full_name, '')), lower(q)) > 0)
             or (phone_like and booking_phone_key(p.phone) = booking_phone_key(regexp_replace(q, '[ -]', '', 'g'))))
      order by p.created_at desc limit 6) x), '[]'::jsonb));
  end if;

  if is_id and platform_can('bookings.read') then
    out := out || jsonb_build_object('bookings', coalesce((select jsonb_agg(x) from (
      select t.id, t.booking_no, t.status, s.name as shop, t.created_at
      from tickets t join shops s on s.id = t.shop_id
      where t.id = q::uuid or t.group_id = q::uuid
      order by t.created_at desc limit 6) x), '[]'::jsonb));
  end if;

  if platform_can('payments') then
    out := out || jsonb_build_object('payments', coalesce((select jsonb_agg(x) from (
      select i.id, i.number, i.egp, i.status, s.name as shop, i.created_at
      from invoices i join shops s on s.id = i.shop_id
      where (is_id and i.id = q::uuid) or (digits <> '' and length(digits) <= 12 and digits = q and i.number = digits::bigint)
         or (length(q) >= 4 and (lower(i.payer_ref) = lower(q) or i.payer = q))
      order by i.created_at desc limit 6) x), '[]'::jsonb));
  end if;

  if platform_can('support.tickets') then
    out := out || jsonb_build_object('tickets', coalesce((select jsonb_agg(x) from (
      select st.id, st.subject, st.status, st.updated_at
      from support_tickets st
      where (is_id and st.id = q::uuid) or (length(q) >= 3 and strpos(lower(st.subject), lower(q)) > 0)
      order by st.updated_at desc limit 6) x), '[]'::jsonb));
  end if;
  return out;
end $$;

create or replace function admin_shop_detail(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; p profiles; su subscriptions; r jsonb;
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into s from shops where id = p_shop;
  if s.id is null then raise exception 'المحل مش موجود.' using errcode = 'P0001', hint = 'shop_not_found'; end if;
  select * into p from profiles where id = s.owner_id;
  select * into su from subscriptions where shop_id = p_shop;
  r := jsonb_build_object(
    'id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'created_at', s.created_at, 'deleted_at', s.deleted_at,
    'is_verified', s.is_verified, 'badge', s.badge, 'admin_hidden', s.admin_hidden, 'admin_suspended', s.admin_suspended,
    'main_shop_id', s.main_shop_id, 'approval_status', s.approval_status,
    'owner', jsonb_build_object('name', p.full_name, 'phone', p.phone, 'created_at', p.created_at,
      'last_sign_in', (select to_jsonb(au) ->> 'last_sign_in_at' from auth.users au where au.id = s.owner_id)),
    'subscription', jsonb_build_object('plan', su.plan, 'state', sub_state(s.id), 'period_end', su.period_end, 'trial_ends_at', su.trial_ends_at),
    'team', (select count(*) from chairs c where c.shop_id = s.id and c.profile_id is not null),
    'chairs', (select count(*) from chairs c where c.shop_id = s.id),
    'branches', (select count(*) from shops b where b.main_shop_id = s.id and b.deleted_at is null),
    'bookings_total', (select count(*) from tickets t where t.shop_id = s.id),
    'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.created_at > now() - interval '30 days'),
    'last_booking_at', (select max(t.created_at) from tickets t where t.shop_id = s.id),
    'last_sale_at', (select max(x.created_at) from receipts x where x.shop_id = s.id and x.voided_at is null),
    'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
    'setup', jsonb_build_object(
      'photo', coalesce(array_length(s.photos, 1), 0) > 0,
      'hours', exists (select 1 from shop_hours h where h.shop_id = s.id),
      'services', exists (select 1 from shop_services v where v.shop_id = s.id),
      'phone', coalesce(p.phone, '') <> ''));
  if platform_can('payments') then
    r := r || jsonb_build_object('invoices', coalesce((select jsonb_agg(x) from (
      select i.id, i.number, i.plan, i.cycle, i.egp, i.status, i.created_at, i.submitted_at
      from invoices i where i.shop_id = s.id order by i.created_at desc limit 6) x), '[]'::jsonb));
  end if;
  return r;
end $$;

do $$ begin
  revoke all on function admin_search(text), admin_shop_detail(uuid) from public, anon;
  grant execute on function admin_search(text), admin_shop_detail(uuid) to authenticated;
end $$;
