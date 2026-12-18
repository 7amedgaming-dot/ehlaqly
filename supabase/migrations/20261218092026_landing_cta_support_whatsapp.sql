-- Landing 3.0, LP3-03: count the barber «كلّمنا على واتساب» button as its own CTA kind.
alter table public.landing_cta_daily drop constraint landing_cta_daily_kind_check;
alter table public.landing_cta_daily add constraint landing_cta_daily_kind_check
  check (kind in ('register', 'book', 'install', 'marketing_whatsapp', 'support_whatsapp', 'plans_open', 'demo_open'));
