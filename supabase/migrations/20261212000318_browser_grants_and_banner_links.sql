-- Audit fixes (2026-12-05).
--
-- 1. Browser table grants, declared instead of inherited.
--    Supabase gives `anon` and `authenticated` ALL on every new table in `public` (default privileges). RLS kept the
--    data safe (no write policy except push_tokens, read policies only where meant), but the grants were one RLS
--    mistake away from an open table, and three app features silently relied on them: reading your own profile
--    (src/lib/sb.ts), saving the Android push token (src/lib/native.ts) and live notifications (src/lib/live.ts).
--    Now: every table-level grant to the browser roles is removed, the explicit column grants (shops, chairs,
--    tickets, reviews, user_settings…) are put back exactly as they were, and the few table grants the app uses
--    are written here. New tables in `public` no longer get the browser grants by default.
--    The least-privilege test runs with Supabase's default privileges, so it sees what production sees.
--
-- 2. Banner links: an in-app link may not start with «//» (a browser reads «//site» as another website).

-- ============================================================ 1. grants
do $$
declare stmts text[]; s text; tname text;
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then return; end if;
  -- the explicit column grants, read from the column ACLs (not information_schema, which also lists columns
  -- covered by a table-level grant); a table revoke removes them too, so they are granted again after it
  select coalesce(array_agg(format('grant %s (%s) on table public.%I to %I', x.priv, x.cols, x.tbl, x.role)), '{}')
    into stmts
  from (select c.relname as tbl, e.privilege_type as priv, r.rolname as role,
               string_agg(quote_ident(a.attname), ', ' order by a.attname) as cols
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attacl is not null
        cross join lateral aclexplode(a.attacl) e
        join pg_roles r on r.oid = e.grantee
        where n.nspname = 'public' and c.relkind in ('r', 'p', 'v') and r.rolname in ('anon', 'authenticated')
        group by 1, 2, 3) x;

  for tname in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm') loop
    execute format('revoke all on table public.%I from anon, authenticated', tname);
  end loop;

  foreach s in array stmts loop execute s; end loop;
end $$;

do $$
declare f text;
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then return; end if;
  -- public lists: review wording and the service catalog
  grant select on table review_suggestions, service_catalog to anon, authenticated;
  -- signed in, each row limited by RLS to its own user
  grant select on table profiles, notifications, user_settings to authenticated;
  grant select, insert, update, delete on table push_tokens to authenticated;
  -- new tables start closed to the browser; grant what a table needs in its own migration
  alter default privileges in schema public revoke all on tables from anon, authenticated;
  -- trigger functions are never called directly; some were revoked only from public, and Supabase grants
  -- execute to anon / authenticated by name
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prorettype = 'trigger'::regtype loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ============================================================ 2. banner links
alter table platform_banners drop constraint if exists platform_banners_link_check;
alter table platform_banners add constraint platform_banners_link_check check (link is null or (length(link) <= 300
  and link ~ '^(https://[^[:space:]]{3,}|/([A-Za-z0-9_?=&.-][A-Za-z0-9/_?=&.-]*)?)$'));

-- live version from 20261212000315_areas_banners_terms_versions.sql; the path form may not start with «//»
create or replace function admin_banner_save(p_id uuid, p_text_ar text, p_text_en text, p_link text, p_audience text,
                                             p_starts_at timestamptz, p_ends_at timestamptz, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; l text := nullif(btrim(coalesce(p_link, '')), ''); st timestamptz := coalesce(p_starts_at, now());
begin
  if not platform_can('listings') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if length(btrim(coalesce(p_text_ar, ''))) not between 2 and 200 or length(btrim(coalesce(p_text_en, ''))) > 200 then
    raise exception 'نص الإعلان من 2 لـ 200 حرف.' using errcode = 'P0001';
  end if;
  if coalesce(p_audience, '') not in ('customers', 'barbers', 'everyone') then raise exception 'الجمهور مش مظبوط.' using errcode = 'P0001'; end if;
  if l is not null and (length(l) > 300 or l !~ '^(https://[^[:space:]]{3,}|/([A-Za-z0-9_?=&.-][A-Za-z0-9/_?=&.-]*)?)$') then
    raise exception 'الرابط لازم يبدأ بـ https:// أو / .' using errcode = 'P0001';
  end if;
  if p_ends_at is null or p_ends_at <= st or p_ends_at > st + interval '180 days' then
    raise exception 'المدة من دقيقة لـ 180 يوم.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into platform_banners (text_ar, text_en, link, audience, starts_at, ends_at, active)
    values (btrim(p_text_ar), btrim(coalesce(p_text_en, '')), l, p_audience, st, p_ends_at, coalesce(p_active, true)) returning id into v_id;
  else
    update platform_banners set text_ar = btrim(p_text_ar), text_en = btrim(coalesce(p_text_en, '')), link = l, audience = p_audience,
      starts_at = st, ends_at = p_ends_at, active = coalesce(p_active, true)
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'الإعلان ده مش موجود.' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;
