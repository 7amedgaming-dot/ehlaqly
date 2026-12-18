-- Landing 3.0, LP3-01 part 2.
-- 1) Where a new shop came from: the landing page's utm_* / ref tags, saved once by the owner right after
--    register_shop. Only fixed keys and short plain tags; no browser grant on the column.
-- 2) Landing speed: daily counts of Web Vitals ratings (good / needs_improvement / poor) per metric, from /api/lp.

alter table public.shops add column signup_source jsonb;

create function public.shop_set_signup_source(p_shop uuid, p_source jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text; v jsonb;
begin
  perform require_owner(p_shop);
  if p_source is null or jsonb_typeof(p_source) <> 'object' or p_source = '{}'::jsonb then return; end if;
  for k, v in select * from jsonb_each(p_source) loop
    if k not in ('utm_source', 'utm_medium', 'utm_campaign', 'ref') or jsonb_typeof(v) <> 'string'
       or (v #>> '{}') !~ '^[A-Za-z0-9_.-]{1,64}$' then
      raise exception 'مصدر التسجيل مش مظبوط.';
    end if;
  end loop;
  update shops set signup_source = p_source where id = p_shop and signup_source is null;
end $$;
revoke execute on function public.shop_set_signup_source(uuid, jsonb) from public, anon;
grant execute on function public.shop_set_signup_source(uuid, jsonb) to authenticated;

create table public.landing_vitals_daily (
  day date not null,
  metric text not null check (metric in ('LCP', 'CLS', 'INP', 'FCP', 'TTFB')),
  rating text not null check (rating in ('good', 'needs_improvement', 'poor')),
  n integer not null default 0 check (n >= 0),
  primary key (day, metric, rating)
);
alter table public.landing_vitals_daily enable row level security;
revoke all on public.landing_vitals_daily from public, anon, authenticated;

create function public.landing_vital_count(p_metric text, p_rating text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into landing_vitals_daily as d (day, metric, rating, n)
  values ((now() at time zone 'Africa/Cairo')::date, p_metric, p_rating, 1)
  on conflict (day, metric, rating) do update set n = d.n + 1;
end $$;
revoke execute on function public.landing_vital_count(text, text) from public, anon, authenticated;
grant execute on function public.landing_vital_count(text, text) to service_role;
