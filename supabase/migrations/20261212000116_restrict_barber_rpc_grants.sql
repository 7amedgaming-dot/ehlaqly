-- Supabase grants execute directly to browser roles by default. Revoking from PUBLIC alone
-- leaves the individual anon grant in place. The RPCs also retain their per-user owner checks.
revoke execute on function register_owner(text, text, text, text, double precision, double precision),
  shop_setup_get(uuid), shop_setup_dismiss(uuid),
  shop_service_configure(uuid, text, text, int, boolean, text, text, int), shop_service_remove(uuid, text),
  join_as_worker(text, text, text), request_shop_join(text, text, text), my_shop_join_requests(),
  shop_join_pending(uuid), shop_join_decide(uuid, uuid, boolean, uuid) from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function register_owner(text, text, text, text, double precision, double precision),
      shop_setup_get(uuid), shop_setup_dismiss(uuid),
      shop_service_configure(uuid, text, text, int, boolean, text, text, int), shop_service_remove(uuid, text),
      join_as_worker(text, text, text), request_shop_join(text, text, text), my_shop_join_requests(),
      shop_join_pending(uuid), shop_join_decide(uuid, uuid, boolean, uuid) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function register_owner(text, text, text, text, double precision, double precision),
      shop_setup_get(uuid), shop_setup_dismiss(uuid),
      shop_service_configure(uuid, text, text, int, boolean, text, text, int), shop_service_remove(uuid, text),
      join_as_worker(text, text, text), request_shop_join(text, text, text), my_shop_join_requests(),
      shop_join_pending(uuid), shop_join_decide(uuid, uuid, boolean, uuid) to authenticated;
  end if;
end $$;
