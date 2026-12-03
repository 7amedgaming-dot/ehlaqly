-- Phase 07, R11.2 part 1: chair names, numbers and order; free / busy / break / out of service.
--   * chairs.label: an optional chair name («كرسي الشباك»); the number is its place in the order (position + 1).
--   * shop_chair_label / shop_chair_move (owner): name a chair, move it up or down one place.
--   * chairs.off_reason: why a chair is 'off': 'break' (back soon) or 'out_of_service'. The status values stay the
--     same (free / busy / waiting / off), so the queue estimate, counts and every existing rule keep working.
--     A trigger clears the reason whenever a chair is no longer off.
--   * shop_chair_state(chair, 'free' | 'break' | 'out_of_service') (staff, own chair for a worker, like the other
--     chair actions); a busy or waiting chair is refused. shop_toggle_break keeps working and records a break.
--   * shop_state (desk) and shop_public (shop page) return label and off_reason.
-- Part 2 (a fixed or a changing worker per chair) comes in its own PR.

alter table chairs add column if not exists label text check (label is null or length(label) between 1 and 30);
alter table chairs add column if not exists off_reason text check (off_reason is null or off_reason in ('break', 'out_of_service'));

create or replace function chairs_off_reason_clear() returns trigger
language plpgsql as $$
begin
  if new.status <> 'off' then new.off_reason := null; end if;
  return new;
end $$;
drop trigger if exists chairs_off_reason_clear on chairs;
create trigger chairs_off_reason_clear before insert or update of status, off_reason on chairs
  for each row execute function chairs_off_reason_clear();

/** Staff: a chair is free, on a break, or out of service. */
create or replace function shop_chair_state(p_chair uuid, p_state text) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair);
begin
  if p_state not in ('free', 'break', 'out_of_service') then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  if c.status in ('busy', 'waiting') then
    raise exception 'الكرسي مشغول دلوقتي. خلّص الزبون الأول.' using errcode = 'P0001';
  end if;
  update chairs set status = case when p_state = 'free' then 'free' else 'off' end,
                    off_reason = case when p_state = 'free' then null else p_state end
   where id = c.id;
  perform settle_shop(c.shop_id, now());
end $$;

/** Owner: the chair's name (empty = no name). */
create or replace function shop_chair_label(p_chair uuid, p_label text) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs; l text := nullif(trim(coalesce(p_label, '')), '');
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الكرسي مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if length(l) > 30 then raise exception 'اسم الكرسي 30 حرف بالكتير.' using errcode = 'P0001'; end if;
  update chairs set label = l where id = c.id;
end $$;

/** Owner: move a chair one place up (-1) or down (+1); at either end nothing moves. */
create or replace function shop_chair_move(p_chair uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs; o chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الكرسي مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if p_dir not in (-1, 1) then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  perform lock_shop(c.shop_id);
  select * into o from chairs where shop_id = c.shop_id
     and case when p_dir > 0 then position > c.position else position < c.position end
   order by case when p_dir > 0 then position end, case when p_dir < 0 then position end desc limit 1;
  if o.id is null then return; end if;
  update chairs set position = -1 - c.position where id = c.id;   -- (shop_id, position) is unique: swap through a free value
  update chairs set position = c.position where id = o.id;
  update chairs set position = o.position where id = c.id;
end $$;

-- live version copied from 20261115000000_init.sql; a break now records its reason.
create or replace function shop_toggle_break(p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair);
begin
  if c.status = 'free' then update chairs set status = 'off', off_reason = 'break' where id = c.id;
  elsif c.status = 'off' then update chairs set status = 'free' where id = c.id; end if;
  perform settle_shop(c.shop_id, now());
end $$;

-- live version copied from 20261115000000_init.sql; chairs carry label and off_reason.
create or replace function shop_state(p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare staff boolean := is_shop_staff(p_shop) or is_admin(); res jsonb;
begin
  if not exists (select 1 from shops where id = p_shop and (is_verified or staff)) then return null; end if;
  select jsonb_build_object(
    'chairs', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'position', c.position, 'barber', c.barber_name, 'status', c.status, 'label', c.label, 'off_reason', c.off_reason,
        'ends_at', c.ends_at, 'grace_until', c.grace_until) order by c.position) from chairs c where c.shop_id = p_shop), '[]'),
    'queue', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'no', t.no, 'start_min', e.start_min, 'chair_id', e.chair_id, 'duration_min', t.duration_min,
        'mine', t.customer_id is not distinct from auth.uid() and auth.uid() is not null,
        'name', case when staff or t.customer_id = auth.uid() then t.name end,
        'services', case when staff or t.customer_id = auth.uid() then to_jsonb(t.services) end,
        'source', case when staff then t.source end,
        'checked_in', case when staff then t.checked_in end) order by t.queue_pos)
      from tickets t join shop_estimate(p_shop) e on e.ticket_id = t.id), '[]'),
    'next_no', (select next_ticket_no from shops where id = p_shop)
  ) into res;
  return res;
end $$;

-- live version copied from 20261212000146_customer_search.sql; chairs carry label and off_reason.
create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', s.badge,
    'featured', coalesce(s.featured_until > now(), false),
    'opens_at', case when s.is_open then null else shop_next_open(s.id) end,
    'bookable', shop_bookable(s.id), 'mode', shop_mode(s.id), 'home_service', s.home_service, 'chairs_count', (select count(*) from chairs where shop_id = s.id),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(s.id, c.key),
                                                              'price', svc_price(s, c.key)) order by c.sort)
                          from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
                          where svc_offered(s.id, c.key)), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'barber', ch.barber_name, 'status', ch.status, 'label', ch.label, 'off_reason', ch.off_reason) order by ch.position)
                        from chairs ch where ch.shop_id = s.id), '[]'::jsonb),
    -- true when customers can't see this shop yet: the page is the owner's preview
    'preview', not (s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace') and shop_listed(s.id)),
    'queue_len', s.queue_len, 'free_chairs', s.free_chairs,
    'pay', (select jsonb_build_object('vodafone', p.vodafone is not null, 'instapay', p.instapay is not null, 'card', p.card_pos or p.gateway_ready)
            from shop_pay_settings p where p.shop_id = s.id))
  from shops s
  where s.slug = p_slug and s.deleted_at is null
    and ((s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace') and shop_listed(s.id)) or is_shop_staff(s.id))
$$;

do $$ begin
  revoke all on function chairs_off_reason_clear() from public;
  revoke all on function shop_chair_state(uuid, text), shop_chair_label(uuid, text), shop_chair_move(uuid, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function chairs_off_reason_clear() from anon, authenticated;
    revoke all on function shop_chair_state(uuid, text), shop_chair_label(uuid, text), shop_chair_move(uuid, int) from anon;
    grant execute on function shop_chair_state(uuid, text), shop_chair_label(uuid, text), shop_chair_move(uuid, int) to authenticated;
    execute 'grant select (label, off_reason) on public.chairs to anon, authenticated';
  end if;
end $$;
