-- Admin 2.0 §10 (R25.1): give several shops to one team member at once from the CRM table.
-- admin_crm_save writes the whole follow-up row and refuses an overdue day, so it can't be looped for this.
create or replace function admin_crm_assign(p_shops uuid[], p_owner uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if coalesce(cardinality(p_shops), 0) not between 1 and 1000 then
    raise exception 'اختار من محل لحد 1000 محل.' using errcode = 'P0001';
  end if;
  if p_owner is not null and not exists (select 1 from profiles where id = p_owner and role = 'admin' and deleted_at is null) then
    raise exception 'المسؤول لازم يكون من فريق الإدارة.' using errcode = 'P0001';
  end if;
  insert into shop_crm as c (shop_id, owner_staff, updated_by)
  select s.id, p_owner, auth.uid() from shops s where s.id = any (p_shops) and s.deleted_at is null
  on conflict (shop_id) do update set owner_staff = excluded.owner_staff, updated_at = now(), updated_by = auth.uid()
    where c.owner_staff is distinct from excluded.owner_staff;
  select count(*) into n from shop_crm c join shops s on s.id = c.shop_id
    where c.shop_id = any (p_shops) and s.deleted_at is null and c.owner_staff is not distinct from p_owner;
  return n;
end $$;
revoke all on function admin_crm_assign(uuid[], uuid) from public, anon;
grant execute on function admin_crm_assign(uuid[], uuid) to authenticated;
