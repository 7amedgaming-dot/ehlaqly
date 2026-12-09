-- Admin 2.0 §23 (owner, 2026-12-09): managing the help bot (the FAQ bot from migration 223, no AI).
--   * on / off: app_settings 'help_bot' {"enabled": bool}; help_bot_enabled() for every screen (default on).
--   * which questions people open: faq_hits (question, day, count). No person is stored.
--   * what the bot could not answer: «سؤالي مش هنا» sends faq_misses (section, the words typed, day). No person
--     is stored; the text is short and capped per day. Staff mark them handled.
--   * the person is then offered a support ticket (the existing support desk) or WhatsApp / e-mail.
--   * testing: admin_faq_list already returns hidden questions; the admin screen previews them before they go live.
-- The bot only shows ready answers: it changes nothing in any account.

create table if not exists faq_hits (
  faq_id uuid not null references faq (id) on delete cascade,
  day date not null default (now() at time zone 'Africa/Cairo')::date,
  n int not null default 0,
  primary key (faq_id, day)
);
create table if not exists faq_misses (
  id uuid primary key default gen_random_uuid(),
  section text,
  audience text not null check (audience in ('customer', 'barber')),
  body text not null check (char_length(body) between 3 and 200),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references profiles (id) on delete set null
);
create index if not exists faq_misses_open on faq_misses (created_at desc) where handled_at is null;
alter table faq_hits enable row level security;
alter table faq_misses enable row level security;
revoke all on faq_hits, faq_misses from public, anon, authenticated;

create or replace function help_bot_enabled() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value ->> 'enabled')::boolean from app_settings where key = 'help_bot'), true)
$$;

create or replace function faq_hit(p_faq uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from faq where id = p_faq and active) then return; end if;
  insert into faq_hits (faq_id, n) values (p_faq, 1)
  on conflict (faq_id, day) do update set n = least(faq_hits.n + 1, 1000000);
end $$;

create or replace function faq_miss(p_audience text, p_section text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare b text := btrim(coalesce(p_body, ''));
begin
  if char_length(b) not between 3 and 200 then raise exception 'اكتب سؤالك (من 3 لـ 200 حرف).' using errcode = 'P0001'; end if;
  if (select count(*) from faq_misses where created_at > now() - interval '1 day') >= 300 then return; end if;
  insert into faq_misses (section, audience, body)
  values (case when p_section in ('bookings', 'account', 'reviews', 'problems', 'subscriptions', 'system', 'support') then p_section end,
          case when p_audience = 'barber' then 'barber' else 'customer' end, b);
end $$;

create or replace function admin_help_bot() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('support.tickets') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object('enabled', help_bot_enabled(),
    'top', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'q', f.q_ar, 'section', f.section, 'n', x.n) order by x.n desc)
      from (select faq_id, sum(n) n from faq_hits where day > (now() at time zone 'Africa/Cairo')::date - 30 group by 1 order by 2 desc limit 15) x
      join faq f on f.id = x.faq_id), '[]'::jsonb),
    'misses', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'section', section, 'audience', audience, 'body', body, 'at', created_at) order by created_at desc)
      from (select * from faq_misses where handled_at is null order by created_at desc limit 100) m), '[]'::jsonb),
    'open_misses', (select count(*) from faq_misses where handled_at is null));
end $$;

create or replace function admin_help_bot_set(p_enabled boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('support.tickets') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  insert into app_settings (key, value, updated_at, updated_by) values ('help_bot', jsonb_build_object('enabled', coalesce(p_enabled, true)), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

create or replace function admin_faq_miss_handle(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('support.tickets') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  update faq_misses set handled_at = now(), handled_by = auth.uid() where id = p_id and handled_at is null;
end $$;

do $$ begin
  revoke all on function help_bot_enabled(), faq_hit(uuid), faq_miss(text, text, text), admin_help_bot(), admin_help_bot_set(boolean),
    admin_faq_miss_handle(uuid) from public, anon;
  grant execute on function help_bot_enabled(), faq_hit(uuid), faq_miss(text, text, text) to anon, authenticated;
  grant execute on function admin_help_bot(), admin_help_bot_set(boolean), admin_faq_miss_handle(uuid) to authenticated;
end $$;
