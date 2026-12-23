-- V4 3.1: the admin sees presses on our Google Play links, APK downloads and installs from the browser.
-- They share the anonymous landing counter (a Cairo day, a kind, and here the device as the section): nothing about the person.
-- Real Google Play installs and iPhone home-screen icons are not reported to us; the screen says so.

alter table public.landing_cta_daily drop constraint landing_cta_daily_kind_check;
alter table public.landing_cta_daily add constraint landing_cta_daily_kind_check
  check (kind in ('register', 'book', 'install', 'marketing_whatsapp', 'support_whatsapp', 'plans_open', 'demo_open',
    'play_open', 'apk_download', 'pwa_installed'));

create function admin_install_counts(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare kinds text[] := array['play_open', 'apk_download', 'pwa_installed'];
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'الفترة غير صالحة.' using errcode = '22023'; end if;
  return jsonb_build_object(
    'since', (select min(day) from landing_cta_daily where kind = any(kinds)),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.kind, x.n desc, x.device) from (
      select kind, section as device, sum(n)::int as n
      from landing_cta_daily where kind = any(kinds) and day between p_from and p_to group by 1, 2) x), '[]'::jsonb));
end $$;
revoke all on function admin_install_counts(date, date) from public, anon;
grant execute on function admin_install_counts(date, date) to authenticated;
