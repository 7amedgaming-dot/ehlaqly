-- AC-07: the numbers in a warning or a freeze are today's. Before, they were those of the day the limit was reached, which can
-- be weeks earlier when the rules were watched first and turned on later. The log keeps the numbers of its own day.
create or replace function shop_rules_enforce() returns void
language plpgsql security definer set search_path = public as $$
declare g record; rules_ jsonb := shop_rules();
begin
  for g in
    update shop_rule_log l set warned_at = now() from shops s, shop_rules_eval(rules_) e
    where s.id = l.shop_id and e.shop_id = l.shop_id and e.kind = l.kind and l.level = 'warn' and l.ended_at is null and l.warned_at is null and not shop_frozen(l.shop_id)
    returning l.shop_id, l.kind, e.evidence, s.owner_id, s.name
  loop
    if g.kind = 'quiet' then
      perform notify_user(g.owner_id, g.shop_id, 'warn', 'محلك ساكت بقاله فترة',
        format('محدش من «%s» فتح التطبيق من %s يوم. افتحه عشان المحل يفضل ظاهر للزباين.', g.name, g.evidence ->> 'days'));
    else
      perform notify_user(g.owner_id, g.shop_id, 'warn', 'طلبات كتير من غير رد',
        format('%s من %s طلب في «%s» عدّى وقتهم من غير رد. اقبل أو ارفض كل طلب، عشان المحل ما يختفيش من عند الزباين.',
          g.evidence ->> 'missed', g.evidence ->> 'asked', g.name));
    end if;
  end loop;
  for g in
    select f.shop_id, f.kind, e.evidence, s.owner_id, s.name
    from shop_rule_log f join shop_rule_log w on w.shop_id = f.shop_id and w.kind = f.kind and w.level = 'warn' and w.ended_at is null
      join shops s on s.id = f.shop_id join shop_rules_eval(rules_) e on e.shop_id = f.shop_id and e.kind = f.kind
    where f.level = 'freeze' and f.ended_at is null and not shop_frozen(f.shop_id)
      and case f.kind when 'quiet' then w.warned_at <= now() - interval '72 hours'
        else w.warned_at <= now() - interval '48 hours'
          and (select count(*) from booking_quality_rows(w.warned_at, now(), null, null) q
               where q.shop_id = f.shop_id and ((q.accepted and not q.auto) or q.result in ('rejected', 'expired'))) >= 3 end
    order by f.kind desc   -- a shop at both limits is frozen for the requests, which the team reviews
  loop
    insert into shop_freezes (shop_id, kind, evidence, rules) values (g.shop_id, g.kind, g.evidence, rules_)
      on conflict (shop_id) where lifted_at is null do nothing;
    if found then
      perform notify_user(g.owner_id, g.shop_id, 'warn', 'محلك مش ظاهر للزباين مؤقتًا',
        format('وقفنا ظهور «%s» والطلبات الجديدة. حجوزاتك واشتراكك زي ما هم. افتح لوحة المحل عشان ترجّعه.', g.name));
    end if;
  end loop;
end $$;

-- As before; the lock keeps the daily run and the switch apart, so turning it off can never leave a shop frozen behind it.
create or replace function shop_rules_tick() returns int
language plpgsql security definer set search_path = public as $$
declare rules_ jsonb := shop_rules(); n int;
begin
  perform pg_advisory_xact_lock(hashtext('shop_rules_on'));
  with reached as materialized (
    select e.shop_id, e.kind, l.level, e.evidence from shop_rules_eval(rules_) e
      cross join lateral (values ('warn', true), ('freeze', e.freeze)) l(level, yes) where l.yes),
  closed as (
    update shop_rule_log g set ended_at = now() where ended_at is null and not shop_frozen(g.shop_id)
      and not exists (select 1 from reached x where (x.shop_id, x.kind, x.level) = (g.shop_id, g.kind, g.level)))
  insert into shop_rule_log (shop_id, kind, level, evidence, rules) select shop_id, kind, level, evidence, rules_ from reached
    on conflict (shop_id, kind, level) where ended_at is null do nothing;
  get diagnostics n = row_count;
  if shop_rules_on() then perform shop_rules_enforce(); end if;
  return n;
end $$;

create or replace function admin_shop_rules_switch(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_on is null then raise exception 'اختار تشغيل أو إيقاف.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('shop_rules_on'));
  insert into app_settings (key, value, updated_at, updated_by) values ('shop_rules_on', to_jsonb(p_on), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  if not p_on then
    perform shop_freeze_end(shop_id, 'off', auth.uid(), null) from shop_freezes where lifted_at is null;
    update shop_rule_log set warned_at = null where ended_at is null and warned_at is not null;
  end if;
end $$;
