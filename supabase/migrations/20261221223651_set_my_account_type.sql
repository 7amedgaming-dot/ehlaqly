-- «نوع الحساب» in the settings: a customer can become a barber and back, by themself.
-- A barber who owns a shop or works in one stays a barber (their shop would lose them).
-- «دخول سريع» (anonymous) stays a customer: the profiles trigger already refuses it, checked here first too.
create or replace function set_my_account_type(p_role text) returns text
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); cur text;
begin
  if p_role is null or p_role not in ('customer', 'barber') then
    raise exception 'اختار نوع الحساب.' using errcode = 'P0001';
  end if;
  select role into cur from profiles where id = u and deleted_at is null for update;
  if cur is null or cur not in ('customer', 'barber') then
    raise exception 'نوع الحساب ده مش بيتغيّر من هنا.' using errcode = 'P0001';
  end if;
  if cur = p_role then return cur; end if;
  if p_role = 'barber' and is_anonymous() then
    raise exception 'الحلاق لازم يعمل حساب.' using errcode = 'P0001', hint = 'gmail_required';
  end if;
  if p_role = 'customer' and (
       exists (select 1 from shops where owner_id = u and deleted_at is null)
    or exists (select 1 from chairs c join shops s on s.id = c.shop_id where c.profile_id = u and s.deleted_at is null)) then
    raise exception 'إنت صاحب محل أو شغال في محل. سيب المحل الأول وبعدين غيّر نوع الحساب.' using errcode = 'P0001';
  end if;
  update profiles set role = p_role where id = u;
  return p_role;
end $$;

revoke all on function set_my_account_type(text) from public, anon;
grant execute on function set_my_account_type(text) to authenticated;
