-- «حلاقة في البيت» is removed from the app (product decision, 2026-11-30): the screens are gone, and
-- here the server closes it too, so nobody can use it by calling the API directly.
--   * No shop offers home visits any more (shops.home_service off; the column stays for old rows).
--   * Every home-visit RPC is closed to browser roles (anon, authenticated). The functions, tables and
--     any old rows stay, untouched: switching it back on later is a grant, not a rebuild.
-- Kept: home_chat_allowed (an internal helper the moderation queue reads old messages through) and
-- km_between (distance maths used elsewhere).

update shops set home_service = false where home_service;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'home_request_create', 'home_my_requests', 'home_shop_requests', 'home_shops_for', 'home_offer',
      'home_withdraw', 'home_choose', 'home_cancel', 'home_done', 'home_messages_list', 'home_send',
      'shop_set_home', 'shop_home_price_get', 'shop_home_price_set')
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f.sig); end if;
  end loop;
end $$;
