-- Phone check by an incoming WhatsApp message («ابعتلنا رسالة»): the page shows a 6-digit code, the
-- person sends it from their own WhatsApp to احلقلي's number, and Meta's webhook tells us who sent it.
-- WhatsApp proves the sender's number, so a match means the person owns the phone. Server only
-- (service role); RLS on with no policies. Codes are stored as an HMAC, never in plain text.

create table if not exists wa_checks (
  id uuid primary key default gen_random_uuid(),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  purpose text not null check (purpose in ('signup', 'reset')),
  code_hash text not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  consumed_at timestamptz,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists wa_checks_phone on wa_checks (phone, created_at desc);
alter table wa_checks enable row level security;

/** Housekeeping: old checks go after a day (runs with the hourly rate-limit cleanup). */
create or replace function rate_cleanup() returns void language sql security definer set search_path = public as $$
  delete from rate_hits where at < now() - interval '1 day';
  delete from wa_checks where created_at < now() - interval '1 day';
$$;
