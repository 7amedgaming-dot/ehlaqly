-- Shops no longer reply to reviews in public (owner's master plan, R23.2 / conflict C-13): the shop rates
-- only through its service. The reply box is gone from the app, and here the server closes the RPC too,
-- so nobody can post a reply by calling the API directly. Old replies stay stored (reviews.reply) for
-- the record and the admin; the customer screens no longer show them.

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'shop_review_reply'
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f.sig); end if;
  end loop;
end $$;
