-- Only a controlled launch migration may remove this constraint and start enrolment.
-- Keep the old global switch closed: it would change billing for prelaunch shops.
alter table subscription_v2.release_gate add column enroll_new_shops boolean not null default false,
  add constraint enrollment_not_launched check (not enroll_new_shops);

-- Absence is legacy. No backfill, no timestamp comparisons, no client input.
create table subscription_v2.shop_enrollments (
  shop_id uuid primary key references public.shops(id) on delete restrict,
  enrolled_at timestamptz not null default clock_timestamp()
);
alter table subscription_v2.shop_enrollments enable row level security;
revoke all on subscription_v2.shop_enrollments from public, anon, authenticated, service_role;

create function subscription_v2.enroll_at_creation() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare enabled boolean;
begin
  -- Concurrent inserts can share the lock. Launch/pause must wait for them.
  select enroll_new_shops into strict enabled from subscription_v2.release_gate
    where singleton for share;
  if enabled and new.main_shop_id is null then
    insert into subscription_v2.shop_enrollments(shop_id) values (new.id);
  end if;
  return new;
end $$;
revoke all on function subscription_v2.enroll_at_creation() from public, anon, authenticated, service_role;
create trigger enroll_at_creation after insert on public.shops
  for each row execute function subscription_v2.enroll_at_creation();

-- branch_create links the branch AFTER register_owner. Always resolve the
-- billing root, even if the child acquired a marker during that first insert.
-- Pausing enrollment never downgrades an existing V2 subscription.
create function subscription_v2.is_v2_shop(p_shop uuid) returns boolean
language sql stable security invoker set search_path = pg_catalog as $$
  select exists (
    select 1 from public.shops s
    join subscription_v2.shop_enrollments e on e.shop_id = coalesce(s.main_shop_id, s.id)
    where s.id = p_shop
  )
$$;
revoke all on function subscription_v2.is_v2_shop(uuid) from public, anon, authenticated, service_role;
create function subscription_v2.protect_shop_enrollment() returns trigger
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  raise exception 'Shop enrollment is immutable' using errcode = '55000';
end $$;
revoke all on function subscription_v2.protect_shop_enrollment() from public, anon, authenticated, service_role;
create trigger protect_shop_enrollment before update or delete on subscription_v2.shop_enrollments
  for each row execute function subscription_v2.protect_shop_enrollment();
