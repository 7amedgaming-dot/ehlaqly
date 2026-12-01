-- The longest wait a shop accepts for a «now» booking (owner's master plan R11.8: «حد انتظار وإغلاق تلقائي مع التحكم
-- اليدوي»). shops.max_wait_min (null = no limit, else 15–300 minutes). While the queue's expected wait is longer,
-- new «now» platform bookings are refused with a clear message (hint shop_busy); appointments and the shop's own
-- walk-ins are not affected, and the shop can still close itself by hand (shop_update is_open).

alter table shops add column if not exists max_wait_min int check (max_wait_min is null or max_wait_min between 15 and 300);

create or replace function tickets_max_wait() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; wait numeric;
begin
  if new.source = 'app' and new.scheduled_at is null and new.status = 'requested' then
    select max_wait_min into lim from shops where id = new.shop_id;
    if lim is not null then
      select coalesce(max(start_min), 0) into wait from shop_estimate(new.shop_id, now());
      if wait > lim then
        raise exception '%', format('المحل زحمة دلوقتي: الانتظار أكتر من %s دقيقة. احجز ميعاد، أو جرّب محل تاني قريب.', lim)
          using errcode = 'P0001', hint = 'shop_busy';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists tickets_max_wait on tickets;
create trigger tickets_max_wait before insert on tickets for each row execute function tickets_max_wait();

/** Staff read, the owner sets, the longest wait for a «now» booking (null = no limit). */
create or replace function shop_max_wait_get(p_shop uuid) returns int
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return (select max_wait_min from shops where id = p_shop);
end $$;

create or replace function shop_max_wait_set(p_shop uuid, p_min int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_min is not null and p_min not between 15 and 300 then
    raise exception 'الحد لازم يكون من 15 لـ 300 دقيقة.' using errcode = 'P0001';
  end if;
  update shops set max_wait_min = p_min where id = p_shop;
end $$;

do $$
declare f text;
begin
  revoke all on function tickets_max_wait() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function tickets_max_wait() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function tickets_max_wait() from authenticated; end if;
  foreach f in array array['shop_max_wait_get(uuid)', 'shop_max_wait_set(uuid,int)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
