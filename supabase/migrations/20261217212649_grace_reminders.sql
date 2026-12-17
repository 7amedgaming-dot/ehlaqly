-- SUBSCRIPTION_V2_PLAN 08 (#501): reminders through the 7 grace days after a paid period ends.
-- Before: reminders stopped at the end date, so an owner who missed them got no word until the shop
-- disappeared from search. Now: one notice when grace starts ("the shop is hidden in 7 days") and one
-- on the last day. Keyed in subscription_reminders on the lock time (period_end + 7 days), so they never
-- collide with the 7/3/1 series keyed on period_end. A shop whose payment is sent for review gets none.
-- The rest is plan_end_reminders_tick as defined in 20261212000151_plan_end_reminders.sql.

create or replace function plan_end_reminders_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; stage int; n int := 0;
begin
  for r in
    select s.shop_id, sh.owner_id,
           case when s.status = 'trial' then s.trial_ends_at else s.period_end end as ends_at,
           s.status
    from subscriptions s join shops sh on sh.id = s.shop_id
    where sh.deleted_at is null
      and ((s.status = 'trial' and s.trial_ends_at between now() and now() + interval '7 days')
        or (s.status = 'active' and s.period_end between now() and now() + interval '7 days'))
      and not exists (select 1 from invoices i where i.shop_id = s.shop_id and i.status = 'pending' and i.submitted_at is not null)
  loop
    stage := case when r.ends_at <= now() + interval '1 day' then 1 when r.ends_at <= now() + interval '3 days' then 3 else 7 end;
    if exists (select 1 from subscription_reminders where shop_id = r.shop_id and ends_at = r.ends_at and days <= stage) then continue; end if;
    insert into subscription_reminders (shop_id, ends_at, days)
      select r.shop_id, r.ends_at, d from unnest(array[7, 3, 1]) d where d >= stage
      on conflict do nothing;
    perform notify_user(r.owner_id, r.shop_id, 'warn',
      case when r.status = 'trial' then 'الشهر المجاني قرب يخلص' else 'الاشتراك قرب يخلص' end,
      case stage when 1 then 'فاضل يوم واحد. جدّد من «الاشتراك» عشان المحل يفضل ظاهر للزباين.'
                 when 3 then 'فاضل ٣ أيام. جدّد من «الاشتراك» عشان المحل يفضل ظاهر للزباين.'
                 else 'فاضل ٧ أيام. تقدر تجدّد من دلوقتي من «الاشتراك».' end);
    n := n + 1;
  end loop;

  -- grace: the paid period ended, the shop is still listed until period_end + 7 days
  for r in
    select s.shop_id, sh.owner_id, s.period_end + interval '7 days' as locks_at
    from subscriptions s join shops sh on sh.id = s.shop_id
    where sh.deleted_at is null and s.status = 'active'
      and s.period_end < now() and s.period_end + interval '7 days' > now()
      and not exists (select 1 from invoices i where i.shop_id = s.shop_id and i.status = 'pending' and i.submitted_at is not null)
  loop
    stage := case when r.locks_at <= now() + interval '1 day' then 1 else 7 end;
    if exists (select 1 from subscription_reminders where shop_id = r.shop_id and ends_at = r.locks_at and days <= stage) then continue; end if;
    insert into subscription_reminders (shop_id, ends_at, days)
      select r.shop_id, r.locks_at, d from unnest(array[7, 1]) d where d >= stage
      on conflict do nothing;
    perform notify_user(r.owner_id, r.shop_id, 'warn',
      case stage when 1 then 'المحل هيختفي بكرة' else 'الاشتراك خلص' end,
      case stage when 1 then 'آخر يوم سماح. ابعت الدفع من «الاشتراك» عشان المحل يفضل ظاهر ويستقبل حجوزات.'
                 else 'المحل لسه ظاهر ٧ أيام سماح. ابعت الدفع من «الاشتراك» قبل ما المحل يختفي من البحث.' end);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function plan_end_reminders_tick() from public, anon, authenticated;
