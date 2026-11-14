-- Ehlaqly / احلقلي — Supabase schema (next step: replace the local demo store with this)
-- Run in Supabase SQL editor. Mirrors src/lib/types.ts and the rules in src/lib/queue.ts.

create extension if not exists "pgcrypto";

-- ---------- enums ----------
create type user_role as enum ('customer', 'shop_owner', 'barber', 'admin');
create type chair_status as enum ('free', 'busy', 'waiting', 'off');
create type ticket_status as enum ('queued', 'called', 'serving', 'done', 'paid', 'cancelled', 'no_show');
create type ticket_source as enum ('app', 'walk_in', 'qr');
create type travel_mode as enum ('walk', 'car');
create type pay_method as enum ('app_wallet', 'vodafone_cash', 'instapay', 'card', 'cash');
create type pay_status as enum ('pending', 'paid', 'failed', 'refunded');

-- ---------- tables ----------
create table profiles (
  id uuid primary key references auth.users on delete cascade,
  role user_role not null default 'customer',
  full_name text not null default '',
  phone text unique,
  wallet_balance numeric(10,2) not null default 0,
  points int not null default 0,
  visits_count int not null default 0,
  no_show_count int not null default 0,
  created_at timestamptz not null default now()
);

create table shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  name text not null,
  slug text not null unique,
  area text not null default '',
  address text not null default '',
  lat double precision not null,
  lng double precision not null,
  phone text,
  photos text[] not null default '{}',
  opening_hours jsonb not null default '{}',
  price_multiplier numeric(4,2) not null default 1,
  is_verified boolean not null default false,
  is_open boolean not null default false,
  auto_advance boolean not null default true,
  deposit_amount numeric(10,2) not null default 0, -- legacy field; new bookings do not collect deposits
  grace_minutes int not null default 5 check (grace_minutes between 2 and 20),
  next_ticket_no int not null default 1,
  rating_avg numeric(3,2) not null default 0,
  rating_count int not null default 0,
  created_at timestamptz not null default now()
);

create table barbers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  profile_id uuid references profiles(id),
  name text not null,
  avatar_url text,
  commission_pct int not null default 40 check (commission_pct between 0 and 100),
  is_active boolean not null default true
);

create table services (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  key text not null,              -- hair | beard | both | kids | skin | custom
  name text not null,
  duration_min int not null check (duration_min > 0),
  price numeric(10,2) not null,
  is_active boolean not null default true
);

create table tickets (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  customer_id uuid references profiles(id),
  display_no int not null,
  guest_name text,
  guest_phone text,
  source ticket_source not null,
  service_id uuid not null references services(id),
  duration_min int not null,
  price numeric(10,2) not null,
  preferred_barber_id uuid references barbers(id),
  status ticket_status not null default 'queued',
  queue_position double precision not null,      -- ordering inside the shop queue
  travel_mode travel_mode not null default 'walk',
  checked_in boolean not null default false,
  grace_used boolean not null default false,
  bumps int not null default 0,
  deposit numeric(10,2) not null default 0,
  deposit_refunded boolean not null default false,
  barber_id uuid references barbers(id),
  notified_leave_at timestamptz,
  called_at timestamptz,
  grace_until timestamptz,
  started_at timestamptz,
  expected_end_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index tickets_shop_active on tickets (shop_id, status, queue_position);
create unique index one_active_ticket_per_customer on tickets (customer_id)
  where status in ('queued', 'called', 'serving', 'done') and customer_id is not null;

create table chairs (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  barber_id uuid not null references barbers(id),
  status chair_status not null default 'off',
  ticket_id uuid references tickets(id),
  updated_at timestamptz not null default now()
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets(id),
  amount numeric(10,2) not null,
  tip numeric(10,2) not null default 0,
  deposit_applied numeric(10,2) not null default 0,
  method pay_method not null,
  status pay_status not null default 'pending',
  provider_ref text,
  created_at timestamptz not null default now()
);

create table reviews (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null unique references tickets(id),
  shop_id uuid not null references shops(id),
  barber_id uuid references barbers(id),
  customer_id uuid not null references profiles(id),
  stars int not null check (stars between 1 and 5),
  tags text[] not null default '{}',
  comment text not null default '',
  created_at timestamptz not null default now()
);

create table service_durations_log (
  barber_id uuid not null references barbers(id),
  service_id uuid not null references services(id),
  actual_minutes int not null,
  created_at timestamptz not null default now()
);

create table offers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  title text not null,
  discount_pct int not null check (discount_pct between 1 and 90),
  days int[] not null default '{0,1,2,3,4,5,6}',
  start_time time not null,
  end_time time not null,
  is_active boolean not null default true
);

-- ---------- helpers ----------
create or replace function is_shop_staff(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops s where s.id = p_shop and s.owner_id = auth.uid())
      or exists (select 1 from barbers b where b.shop_id = p_shop and b.profile_id = auth.uid());
$$;
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------- row level security ----------
alter table profiles enable row level security;
alter table shops enable row level security;
alter table barbers enable row level security;
alter table services enable row level security;
alter table chairs enable row level security;
alter table tickets enable row level security;
alter table payments enable row level security;
alter table reviews enable row level security;
alter table offers enable row level security;
alter table service_durations_log enable row level security;

create policy "own profile" on profiles for select using (id = auth.uid() or is_admin());
create policy "update own profile" on profiles for update using (id = auth.uid());

-- public catalog: anyone can see verified shops, their barbers, services, chairs and offers
create policy "public shops" on shops for select using (is_verified or owner_id = auth.uid() or is_admin());
create policy "owner edits shop" on shops for update using (owner_id = auth.uid() or is_admin());
create policy "owner creates shop" on shops for insert with check (owner_id = auth.uid());
create policy "public barbers" on barbers for select using (true);
create policy "staff edits barbers" on barbers for all using (is_shop_staff(shop_id)) with check (is_shop_staff(shop_id));
create policy "public services" on services for select using (true);
create policy "staff edits services" on services for all using (is_shop_staff(shop_id)) with check (is_shop_staff(shop_id));
create policy "public chairs" on chairs for select using (true);
create policy "public offers" on offers for select using (true);
create policy "staff edits offers" on offers for all using (is_shop_staff(shop_id)) with check (is_shop_staff(shop_id));

-- tickets: customers see their own; staff see their shop's. Queue *counts* for the public come from an RPC.
create policy "my tickets" on tickets for select using (customer_id = auth.uid() or is_shop_staff(shop_id) or is_admin());
create policy "my payments" on payments for select using (
  exists (select 1 from tickets t where t.id = ticket_id and (t.customer_id = auth.uid() or is_shop_staff(t.shop_id))) or is_admin());
create policy "public reviews" on reviews for select using (true);
-- All writes to tickets/chairs/payments/reviews go through SECURITY DEFINER RPCs (below), never direct inserts.

-- ---------- RPCs to implement (port the logic from src/lib/queue.ts and src/lib/actions.ts) ----------
-- get_shop_queue_state(p_shop uuid)        → chairs, ordered queue with estimated_start + assigned chair, wait for a new customer
-- book_ticket(p_shop, p_service, p_barber, p_travel_mode)   → free booking; checks one active ticket and shop open
-- join_by_qr(p_shop_slug, p_name, p_phone, p_service)
-- check_in(p_ticket)  /  bump_ticket(p_ticket)  /  cancel_ticket(p_ticket)  (no deposit or refund)
-- shop_finish_chair(p_chair) / shop_start_next(p_chair) / shop_toggle_break(p_chair)
-- shop_mark_arrived(p_chair) / shop_mark_no_show(p_chair) / shop_remove_ticket(p_ticket) / shop_add_walk_in(...)
-- pay_ticket(p_ticket, p_method, p_tip, p_stars, p_tags, p_comment)
-- tick()  — scheduled every minute (pg_cron or Vercel Cron): expire grace periods, send "leave now" pushes
-- Each RPC: run inside one transaction, lock the shop row (select ... for update) to avoid double-seating a chair.

-- realtime: publish chair/ticket changes so customers and the dashboard update live
alter publication supabase_realtime add table chairs, tickets;
