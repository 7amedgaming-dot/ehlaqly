-- «نسيت كلمة السر» by e-mail: each account can add a recovery e-mail (confirmed with a code).
-- Written only by the server (service role) after the code is checked; the owner can read their own.

create table if not exists recovery_emails (
  user_id uuid primary key references profiles (id) on delete cascade,
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' and length(email) <= 254),
  verified_at timestamptz not null default now()
);
alter table recovery_emails enable row level security;
drop policy if exists recovery_email_own on recovery_emails;
create policy recovery_email_own on recovery_emails for select using (user_id = auth.uid());

-- The same code table carries e-mail codes: confirming the address, and resetting the password.
alter table otp_codes add column if not exists email text;
alter table otp_codes drop constraint if exists otp_codes_purpose_check;
alter table otp_codes add constraint otp_codes_purpose_check check (purpose in ('signup', 'reset', 'email_verify', 'email_reset'));

/** The signed-in person's recovery e-mail, masked (m***@gmail.com), or null. */
create or replace function my_recovery_email() returns text
language sql stable security definer set search_path = public as $$
  select regexp_replace(email, '^(.)[^@]*', '\1***') from recovery_emails where user_id = auth.uid()
$$;

/** Remove it (the owner). */
create or replace function recovery_email_remove() returns void
language sql security definer set search_path = public as $$
  delete from recovery_emails where user_id = auth.uid()
$$;
