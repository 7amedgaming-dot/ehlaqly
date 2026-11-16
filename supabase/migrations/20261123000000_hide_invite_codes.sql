-- Security fix: the shop's staff invite code was readable by anyone through the public API
-- (select * from shops). With it, any signed-in person could join any shop as staff (join_as_worker)
-- and see customers' names and phone numbers. Also hides who wrote each review and each chair's
-- account and commission.
--
--  * Browser roles (anon, authenticated) may read only listed columns of shops, chairs and reviews.
--    SECURITY DEFINER functions are not affected. A NEW column on these tables is NOT readable from
--    the browser until it is granted here (add it to a new migration).
--  * Every existing invite code is replaced (they were exposed), and new ones are 10 characters
--    from a 32-letter alphabet (about 10^15 combinations) instead of 6 hex characters.

create or replace function gen_invite_code() returns text
language plpgsql volatile set search_path = public as $$
declare abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; code text; i int;
begin
  loop
    code := '';
    for i in 1..10 loop
      code := code || substr(abc, 1 + floor(random() * 32)::int, 1);
    end loop;
    exit when not exists (select 1 from shops where invite_code = code);
  end loop;
  return code;
end $$;

create or replace function shops_strong_invite() returns trigger
language plpgsql set search_path = public as $$
begin
  new.invite_code := gen_invite_code();
  return new;
end $$;

drop trigger if exists shops_strong_invite on shops;
create trigger shops_strong_invite before insert on shops for each row execute function shops_strong_invite();

-- the old codes were public: replace them all
update shops set invite_code = gen_invite_code();

/** The owner's invite code for adding barbers (owner only). */
create or replace function shop_invite_code(p_shop uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return (select invite_code from shops where id = p_shop);
end $$;

do $$
declare f text;
begin
  foreach f in array array['gen_invite_code()', 'shops_strong_invite()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;

  if exists (select 1 from pg_roles where rolname = 'anon') and exists (select 1 from pg_roles where rolname = 'authenticated') then
    -- shops: everything except the invite code
    revoke select on public.shops from anon, authenticated;
    execute (select format('grant select (%s) on public.shops to anon, authenticated', string_agg(quote_ident(column_name), ', '))
             from information_schema.columns where table_schema = 'public' and table_name = 'shops' and column_name <> 'invite_code');
    -- chairs: no account id or commission
    revoke select on public.chairs from anon, authenticated;
    execute (select format('grant select (%s) on public.chairs to anon, authenticated', string_agg(quote_ident(column_name), ', '))
             from information_schema.columns where table_schema = 'public' and table_name = 'chairs' and column_name not in ('profile_id', 'commission_pct'));
    -- reviews: no customer id
    revoke select on public.reviews from anon, authenticated;
    execute (select format('grant select (%s) on public.reviews to anon, authenticated', string_agg(quote_ident(column_name), ', '))
             from information_schema.columns where table_schema = 'public' and table_name = 'reviews' and column_name <> 'customer_id');
  end if;
end $$;
