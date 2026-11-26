-- Rename the middle plan without changing its identity or tier rules.
update plans set name = 'محل متوسط' where key = 'pro';

create or replace function shop_set_auto_accept(p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if coalesce(p_on, false) and shop_mode(p_shop) = 'simple' then
    raise exception 'القبول التلقائي في «محل متوسط» و«محل كبير» بس.' using errcode = 'P0001';
  end if;
  update shops set auto_accept = coalesce(p_on, false) where id = p_shop;
end $$;

create or replace function require_tier(p_shop uuid, p_tier int) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if is_admin() or shop_tier(p_shop) <= p_tier then return; end if;
  raise exception '%', case when p_tier = 1 then 'الميزة دي في باقة «محل كبير». رقّي باقتك من «الاشتراك».'
                            else 'الميزة دي في باقة «محل متوسط» وأعلى. رقّي باقتك من «الاشتراك».' end
    using errcode = 'P0001';
end $$;
