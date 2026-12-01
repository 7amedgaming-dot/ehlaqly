-- Master plan R8.10 (devices and sessions) and R8.11 (export my data).
--
-- Devices: Supabase keeps one row per signed-in device in auth.sessions (its refresh tokens hang off
-- it with on delete cascade). Deleting the row ends that device's session: it can't refresh and must
-- sign in again. Its current access token stays valid until it expires (Supabase default: 1 hour),
-- because JWTs are checked by signature, not looked up. The current device comes from the JWT's
-- session_id claim. Each person sees and ends only their own sessions.

/** The person's signed-in devices, newest activity first (at most 30). */
create or replace function my_sessions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user(); cur text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id'; out jsonb;
begin
  select coalesce(jsonb_agg(x order by x ->> 'last_seen' desc), '[]'::jsonb) into out from (
    select jsonb_build_object('id', s.id, 'created_at', s.created_at,
             'last_seen', coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at),
             'user_agent', left(coalesce(s.user_agent, ''), 300), 'ip', host(s.ip),
             'current', s.id::text = cur) as x
    from auth.sessions s where s.user_id = u
    order by coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at) desc limit 30
  ) q;
  return out;
end $$;

/** Signs out one of the person's own devices (not this one: «خروج» does that). */
create or replace function sign_out_session(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); cur text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
begin
  if p_session::text = cur then
    raise exception 'ده الجهاز اللي إنت عليه. استخدم «خروج».' using errcode = 'P0001';
  end if;
  delete from auth.sessions where id = p_session and user_id = u;
  if not found then raise exception 'الجهاز ده مش موجود أو خرج خلاص.' using errcode = 'P0001'; end if;
end $$;

/**
 * «نزّل بياناتي»: everything احلقلي keeps about the person, as one JSON file they download.
 * Only their own rows: profile, settings, bookings, reviews they wrote, favourites, recent
 * notifications, and for an owner their shops and احلقلي's plan invoices to those shops.
 */
create or replace function export_my_data() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user();
begin
  return jsonb_build_object(
    'exported_at', now(),
    'profile', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'role', p.role,
                  'visits', p.visits, 'no_shows', p.no_shows, 'created_at', p.created_at) from profiles p where p.id = u),
    'settings', (select prefs from user_settings where user_id = u),
    'bookings', (select coalesce(jsonb_agg(jsonb_build_object('shop', s.name, 'no', t.no, 'status', t.status, 'services', t.services,
                   'price', t.price, 'scheduled_at', t.scheduled_at, 'created_at', t.created_at) order by t.created_at desc), '[]'::jsonb)
                 from tickets t join shops s on s.id = t.shop_id where t.customer_id = u),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('shop', s.name, 'stars', r.stars, 'tags', r.tags, 'comment', r.comment,
                  'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                from reviews r join shops s on s.id = r.shop_id where r.customer_id = u),
    'favorites', (select coalesce(jsonb_agg(jsonb_build_object('shop', s.name, 'created_at', f.created_at)), '[]'::jsonb)
                  from favorites f join shops s on s.id = f.shop_id where f.customer_id = u),
    'notifications', (select coalesce(jsonb_agg(jsonb_build_object('title', n.title, 'body', n.body, 'created_at', n.created_at) order by n.created_at desc), '[]'::jsonb)
                      from (select * from notifications where user_id = u order by created_at desc limit 200) n),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'slug', s.slug, 'area', s.area, 'hours', s.hours,
                'created_at', s.created_at,
                'plan_invoices', (select coalesce(jsonb_agg(jsonb_build_object('plan', i.plan, 'cycle', i.cycle, 'egp', i.egp, 'status', i.status,
                                    'period_start', i.period_start, 'period_end', i.period_end, 'created_at', i.created_at) order by i.created_at desc), '[]'::jsonb)
                                  from invoices i where i.shop_id = s.id))), '[]'::jsonb)
              from shops s where s.owner_id = u and s.deleted_at is null)
  );
end $$;

do $$ begin
  revoke all on function my_sessions() from public;
  revoke all on function sign_out_session(uuid) from public;
  revoke all on function export_my_data() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function my_sessions() from anon';
    execute 'revoke all on function sign_out_session(uuid) from anon';
    execute 'revoke all on function export_my_data() from anon';
    execute 'grant execute on function my_sessions() to authenticated';
    execute 'grant execute on function sign_out_session(uuid) to authenticated';
    execute 'grant execute on function export_my_data() to authenticated';
  end if;
end $$;
