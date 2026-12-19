-- The admin could not move a shop to Plus or Startup («الباقة دي مش موجودة»): the check read the old plans rows,
-- where V2-only plans are inactive. A V2 shop (every shop since #594) is checked against the V2 offers; an old shop
-- keeps the old check. The rest is admin_shop_set_plan as in 20261212000308_shop_plan_overrides.sql.
create or replace function admin_shop_set_plan(p_shop uuid, p_plan text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare sh shops; su subscriptions; why text := nullif(btrim(p_reason), ''); staff_limit int; workers int;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if coalesce(length(why), 0) not between 3 and 180 then
    raise exception 'اكتب سبب الإجراء من ٣ لـ١٨٠ حرف.' using errcode = 'P0001';
  end if;
  select * into sh from shops where id = p_shop and deleted_at is null;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  if sh.main_shop_id is not null then
    raise exception 'الفرع بيمشي على باقة المحل الرئيسي. غيّر باقة المحل الرئيسي.' using errcode = 'P0001';
  end if;
  if (subscription_v2.is_v2_shop(p_shop) and not exists (select 1 from subscription_v2.offer_versions o where o.plan_key = p_plan))
     or (not subscription_v2.is_v2_shop(p_shop) and not exists (select 1 from plans where key = p_plan and active)) then
    raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001';
  end if;
  select * into su from subscriptions where shop_id = p_shop for update;
  if not found then raise exception 'المحل لسه ماعندوش اشتراك.' using errcode = 'P0001'; end if;
  if su.plan = p_plan then return; end if;
  if su.next_plan_invoice is not null then
    raise exception 'فيه تغيير باقة مدفوع مستني الفترة الجاية. استنى لما يبدأ أو رجّع الفلوس الأول.' using errcode = 'P0001';
  end if;
  staff_limit := (plan_for_shop(p_shop, p_plan)).max_staff;
  workers := plan_worker_count(p_shop);
  if staff_limit is not null and workers > staff_limit then
    raise exception 'عدد العمال الحالي (%) أكتر من حد الباقة الجديدة (%).', workers, staff_limit
      using errcode = 'P0001', hint = 'plan_limit';
  end if;
  update subscriptions set plan = p_plan, updated_at = now() where shop_id = p_shop;
  insert into shop_plan_admin_changes (shop_id, actor, kind, from_plan, to_plan, reason)
  values (p_shop, auth.uid(), 'plan', su.plan, p_plan, why);
end $$;
