-- Owner (Admin 2.0 §9): no word to type to confirm. The admin screen shows one confirm sheet; the database
-- still checks the permission, a fresh 2FA code and branches. p_confirm stays (ignored) so old callers keep working.
-- Copied from 20261212000330_admin_purge_shop.sql without the typed-name check.

create or replace function admin_purge_shop(p_shop uuid, p_confirm text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s shops; c record; n_live int;
begin
  if not platform_can('accounts.delete', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into s from shops where id = p_shop for update;
  if s.id is null then raise exception 'المحل مش موجود.' using errcode = 'P0001', hint = 'shop_not_found'; end if;
  if exists (select 1 from shops b where b.main_shop_id = p_shop) then
    raise exception 'المحل ده ليه فروع. امسح الفروع الأول.' using errcode = 'P0001', hint = 'has_branches';
  end if;

  for c in select distinct customer_id from tickets
           where shop_id = p_shop and customer_id is not null and status in ('requested', 'booked', 'queued', 'called', 'serving') loop
    perform notify_user(c.customer_id, null, 'warn', 'حجزك اتلغى',
      format('%s مبقاش على احلقلي، فحجزك اتلغى. احجز في محل تاني قريب.', s.name));
  end loop;
  select count(*) into n_live from tickets
    where shop_id = p_shop and status in ('requested', 'booked', 'queued', 'called', 'serving');

  update shops set referred_by = null where referred_by = p_shop;

  insert into platform_audit_log (actor, actor_role, aal, action, target_table, target_id, before, after)
  values (auth.uid(), platform_role(auth.uid()), coalesce(jwt_claims() ->> 'aal', 'aal1'), 'purge', 'shops', p_shop::text,
          jsonb_build_object('name', s.name, 'slug', s.slug, 'owner_id', s.owner_id, 'area', s.area, 'created_at', s.created_at), null);

  delete from shops where id = p_shop;
  return jsonb_build_object('id', p_shop, 'name', s.name, 'bookings_cancelled', n_live);
end $$;
