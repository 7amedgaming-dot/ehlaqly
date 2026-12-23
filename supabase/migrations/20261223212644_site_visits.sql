-- V4 3.2: how many devices open the site each day, from which kind of device and from where.
-- Anonymous daily counts like landing_cta_daily: the browser itself knows whether it was counted today, so no id,
-- IP, account or link is stored. Written only by the server route /api/visit (service role, rate limited per IP there).
create table public.site_visits_daily (
  day date not null,
  device text not null check (device in ('app', 'android', 'iphone', 'computer')),
  source text not null check (source in ('direct', 'google', 'facebook', 'instagram', 'tiktok', 'whatsapp', 'youtube', 'other')),
  visits integer not null default 0 check (visits >= 0),       -- a new visit starts after 30 idle minutes
  visitors integer not null default 0 check (visitors >= 0),   -- the device's first visit of that Cairo day
  primary key (day, device, source)
);
alter table public.site_visits_daily enable row level security;
revoke all on public.site_visits_daily from public, anon, authenticated;

create function public.site_visit_count(p_device text, p_source text, p_first boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into site_visits_daily as d (day, device, source, visits, visitors)
  values ((now() at time zone 'Africa/Cairo')::date, p_device, p_source, 1, case when p_first then 1 else 0 end)
  on conflict (day, device, source) do update set visits = d.visits + 1, visitors = d.visitors + excluded.visitors;
end $$;
revoke all on function public.site_visit_count(text, text, boolean) from public, anon, authenticated;
grant execute on function public.site_visit_count(text, text, boolean) to service_role;

create function public.admin_site_visits(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'الفترة غير صالحة.' using errcode = '22023'; end if;
  return (
    with x as (select * from site_visits_daily where day between p_from and p_to)
    select jsonb_build_object(
      'since', (select min(day) from site_visits_daily),
      'visits', (select coalesce(sum(visits), 0)::int from x),
      'visitors', (select coalesce(sum(visitors), 0)::int from x),
      'devices', coalesce((select jsonb_agg(to_jsonb(g) order by g.visits desc, g.key) from
        (select device as key, sum(visits)::int as visits from x group by 1) g), '[]'::jsonb),
      'sources', coalesce((select jsonb_agg(to_jsonb(g) order by g.visits desc, g.key) from
        (select source as key, sum(visits)::int as visits from x group by 1) g), '[]'::jsonb)));
end $$;
revoke all on function public.admin_site_visits(date, date) from public, anon;
grant execute on function public.admin_site_visits(date, date) to authenticated;
