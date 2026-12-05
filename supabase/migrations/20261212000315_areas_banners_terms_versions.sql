-- R25.6 rest (phase 15): areas, banners, and policy versions with re-consent. Flags and maintenance mode exist
-- (migration 222).
--   * platform_areas: the list of areas احلقلي works in (name, English name, order, on / off). The shop forms
--     suggest them; a shop's own area text is not changed. Admin: «shops.edit».
--   * platform_banners: a short message with an optional link, for customers, barbers or everyone, between two
--     times. banners_now() gives the caller's current ones (a barber or shop team account sees «barbers»).
--     Admin: «listings».
--   * Terms version: app_settings 'terms_version' {version, summary}. Every signed-in account whose accepted version
--     is older is asked to accept again (my_terms_status). accept_terms now refuses a version older than the
--     required one. Admin: «platform» (super admin), a sensitive action.
--   Changes to the three go to the platform audit log.

-- ============================================================ areas
create table if not exists platform_areas (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 2 and 40),
  name_en text not null default '' check (length(name_en) <= 40),
  sort int not null default 0 check (sort between 0 and 10000),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table platform_areas enable row level security;
revoke all on platform_areas from public, anon, authenticated;
drop trigger if exists platform_audit on platform_areas;
create trigger platform_audit after insert or update or delete on platform_areas for each row execute function platform_audit_row('always', 'id');

create or replace function areas_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'name_en', name_en) order by sort, name), '[]'::jsonb)
  from platform_areas where active
$$;

create or replace function admin_areas() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'name_en', name_en, 'sort', sort, 'active', active,
           'shops', (select count(*) from shops s where s.deleted_at is null and s.area = a.name)) order by sort, name)
         from platform_areas a), '[]'::jsonb);
end $$;

create or replace function admin_area_save(p_id uuid, p_name text, p_name_en text default '', p_sort int default 0, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); v_id uuid;
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if length(v) not between 2 and 40 or length(btrim(coalesce(p_name_en, ''))) > 40 or coalesce(p_sort, 0) not between 0 and 10000 then
    raise exception 'اسم المنطقة من 2 لـ 40 حرف.' using errcode = 'P0001';
  end if;
  if exists (select 1 from platform_areas where lower(name) = lower(v) and id is distinct from p_id) then
    raise exception 'المنطقة دي موجودة.' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into platform_areas (name, name_en, sort, active) values (v, btrim(coalesce(p_name_en, '')), coalesce(p_sort, 0), coalesce(p_active, true))
    returning id into v_id;
  else
    update platform_areas set name = v, name_en = btrim(coalesce(p_name_en, '')), sort = coalesce(p_sort, 0), active = coalesce(p_active, true), updated_at = now()
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'المنطقة دي مش موجودة.' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;

create or replace function admin_area_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  delete from platform_areas where id = p_id;   -- shops keep their own area text
end $$;

-- ============================================================ banners
create table if not exists platform_banners (
  id uuid primary key default gen_random_uuid(),
  text_ar text not null check (length(text_ar) between 2 and 200),
  text_en text not null default '' check (length(text_en) <= 200),
  link text check (link is null or (length(link) <= 300 and link ~ '^(https://[^[:space:]]{3,}|/[A-Za-z0-9/_?=&.-]*)$')),
  audience text not null default 'everyone' check (audience in ('customers', 'barbers', 'everyone')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '180 days')
);
create index if not exists platform_banners_window on platform_banners (ends_at) where active;
alter table platform_banners enable row level security;
revoke all on platform_banners from public, anon, authenticated;
drop trigger if exists platform_audit on platform_banners;
create trigger platform_audit after insert or update or delete on platform_banners for each row execute function platform_audit_row('always', 'id');

/** The banners showing now for the caller: a barber / shop team account sees «barbers», anyone else «customers». */
create or replace function banners_now() returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (
    select case when auth.uid() is not null and (
             exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'barber')
             or exists (select 1 from shops s where s.owner_id = auth.uid() and s.deleted_at is null)
             or exists (select 1 from chairs c where c.profile_id = auth.uid())) then 'barbers' else 'customers' end as aud
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'text_ar', b.text_ar, 'text_en', b.text_en, 'link', b.link) order by b.starts_at desc), '[]'::jsonb)
  from platform_banners b, me
  where b.active and now() >= b.starts_at and now() < b.ends_at and b.audience in ('everyone', me.aud)
$$;

create or replace function admin_banners() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('listings') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(to_jsonb(b) order by b.starts_at desc) from (select * from platform_banners order by starts_at desc limit 100) b), '[]'::jsonb);
end $$;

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
  if l is not null and (length(l) > 300 or l !~ '^(https://[^[:space:]]{3,}|/[A-Za-z0-9/_?=&.-]*)$') then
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

-- ============================================================ terms version and re-consent
/** The terms version every account must have accepted (default: the version written at sign-up since R9.8). */
create or replace function terms_required() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'terms_version'), jsonb_build_object('version', '2026-11', 'summary', ''))
$$;

/** Signed in: which version I accepted, and whether I must accept the current one. */
create or replace function my_terms_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('required', r->>'version', 'summary', r->>'summary', 'accepted', p.terms_version,
                            'needs', p.id is not null and p.deleted_at is null and coalesce(p.terms_version, '') < (r->>'version'))
  from (select terms_required() r) x left join profiles p on p.id = auth.uid()
$$;

/** Super admin: a new terms version; every account is asked to accept it on its next visit. */
create or replace function admin_set_terms_version(p_version text, p_summary text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cur text := terms_required()->>'version';
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_version is null or p_version !~ '^\d{4}-\d{2}$' then raise exception 'النسخة بالشكل 2027-01.' using errcode = 'P0001'; end if;
  if p_version <= cur then raise exception 'النسخة الجديدة لازم تكون بعد %.', cur using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_summary, ''))) not between 5 and 400 then raise exception 'اكتب ملخص التغيير (من 5 لـ 400 حرف).' using errcode = 'P0001'; end if;
  insert into app_settings (key, value, updated_at, updated_by)
  values ('terms_version', jsonb_build_object('version', p_version, 'summary', btrim(p_summary)), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  return terms_required();
end $$;

-- live version from 20261212000137_terms_consent.sql; an older version than the required one is refused
create or replace function accept_terms(p_version text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if p_version is null or p_version !~ '^\d{4}-\d{2}$' then
    raise exception 'نسخة الشروط مش مظبوطة.' using errcode = 'P0001';
  end if;
  if p_version < terms_required()->>'version' then
    raise exception 'فيه نسخة أحدث من الشروط. افتح الصفحة تاني.' using errcode = 'P0001';
  end if;
  update profiles set terms_version = p_version, terms_accepted_at = now() where id = u;
  if not found then raise exception 'كمّل بياناتك الأول.' using errcode = 'P0001'; end if;
end $$;

do $$ begin
  revoke all on function admin_areas(), admin_area_save(uuid, text, text, int, boolean), admin_area_delete(uuid),
    admin_banners(), admin_banner_save(uuid, text, text, text, text, timestamptz, timestamptz, boolean),
    admin_set_terms_version(text, text), my_terms_status() from public, anon;
  grant execute on function admin_areas(), admin_area_save(uuid, text, text, int, boolean), admin_area_delete(uuid),
    admin_banners(), admin_banner_save(uuid, text, text, text, text, timestamptz, timestamptz, boolean),
    admin_set_terms_version(text, text), my_terms_status() to authenticated;
  grant execute on function areas_public(), banners_now(), terms_required() to anon, authenticated;
end $$;
