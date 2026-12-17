-- Landing 3.0, LP3-01: anonymous daily counts of landing page CTA clicks.
-- One row per Cairo day, CTA kind and page section; no IP, user agent, account or session is stored.
-- Written only by the server route /api/lp (service role, rate limited per IP there).

create table public.landing_cta_daily (
  day date not null,
  kind text not null check (kind in ('register', 'book', 'install', 'marketing_whatsapp', 'plans_open', 'demo_open')),
  section text not null check (section ~ '^[a-z_]{1,24}$'),
  n integer not null default 0 check (n >= 0),
  primary key (day, kind, section)
);
alter table public.landing_cta_daily enable row level security;
revoke all on public.landing_cta_daily from public, anon, authenticated;

create function public.landing_cta_count(p_kind text, p_section text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into landing_cta_daily as d (day, kind, section, n)
  values ((now() at time zone 'Africa/Cairo')::date, p_kind, p_section, 1)
  on conflict (day, kind, section) do update set n = d.n + 1;
end $$;
revoke execute on function public.landing_cta_count(text, text) from public, anon, authenticated;
grant execute on function public.landing_cta_count(text, text) to service_role;
