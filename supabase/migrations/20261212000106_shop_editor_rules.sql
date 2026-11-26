-- P3: the shop data screen.
-- 1. Opening hours have one source: the per-day hours (shop_hours). The text customers see
--    (shops.hours) is written from them, in Egyptian words («١٢ الضهر – ٢ بالليل»).
-- 2. Sane limits with codes the screen can branch on: a service price up to 5,000 EGP,
--    an expense up to 1,000,000 EGP.
-- 3. An expense can be edited (shop_expense_update).

-- «٣ العصر», «١٢ الضهر», «١١:٣٠ بالليل»
create or replace function hour_words(p_t time) returns text language sql immutable as $$
  select translate(
    (case when h = 0 then 12 when h > 12 then h - 12 else h end)::text
      || case when m > 0 then ':' || lpad(m::text, 2, '0') else '' end
      || ' ' || case when h < 5 then 'بالليل' when h < 12 then 'الصبح' when h < 16 then 'الضهر' when h < 19 then 'العصر' else 'بالليل' end,
    '0123456789', '٠١٢٣٤٥٦٧٨٩')
  from (select extract(hour from p_t)::int as h, extract(minute from p_t)::int as m) x
$$;

-- The week in one line: «كل يوم ١٢ الضهر – ١٢ بالليل» or «السبت لـ الخميس: … · الجمعة: مقفول».
create or replace function shop_hours_text(p_shop uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  names text[] := array['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
  week int[] := array[6, 0, 1, 2, 3, 4, 5];   -- Saturday first
  r record; cur text; prev text := null; first_day int; last_day int; parts text[] := '{}'; d int;
begin
  if (select count(*) from shop_hours where shop_id = p_shop) <> 7 then return null; end if;
  foreach d in array week loop
    select * into r from shop_hours where shop_id = p_shop and dow = d;
    cur := case when r.closed then 'مقفول' else hour_words(r.opens) || ' – ' || hour_words(r.closes) end;
    if prev is null then first_day := d;
    elsif cur <> prev then
      parts := parts || ((case when first_day = last_day then names[first_day + 1] else names[first_day + 1] || ' لـ ' || names[last_day + 1] end) || ': ' || prev);
      first_day := d;
    end if;
    prev := cur; last_day := d;
  end loop;
  if array_length(parts, 1) is null then return 'كل يوم ' || prev; end if;
  parts := parts || ((case when first_day = last_day then names[first_day + 1] else names[first_day + 1] || ' لـ ' || names[last_day + 1] end) || ': ' || prev);
  return array_to_string(parts, ' · ');
end $$;

create or replace function shop_hours_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare sid uuid := coalesce(new.shop_id, old.shop_id); txt text;
begin
  txt := shop_hours_text(sid);
  if txt is not null then update shops set hours = left(txt, 200) where id = sid and hours is distinct from left(txt, 200); end if;
  return null;
end $$;
drop trigger if exists shop_hours_sync on shop_hours;
create trigger shop_hours_sync after insert or update or delete on shop_hours for each row execute function shop_hours_sync();

-- existing shops: the text follows their per-day hours where they have them; others keep their text
update shops s set hours = left(shop_hours_text(s.id), 200)
where (select count(*) from shop_hours h where h.shop_id = s.id) = 7;

-- a service price up to 5,000 EGP (old prices above it stay until they are changed)
create or replace function shop_services_price_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.price > 5000 and (tg_op = 'INSERT' or new.price is distinct from old.price) then
    raise exception 'سعر الخدمة لازم يبقى ٥٬٠٠٠ جنيه أو أقل.' using errcode = 'P0001', hint = 'price_too_high';
  end if;
  return new;
end $$;
drop trigger if exists shop_services_price_guard on shop_services;
create trigger shop_services_price_guard before insert or update on shop_services for each row execute function shop_services_price_guard();

-- an expense up to 1,000,000 EGP
create or replace function shop_expenses_amount_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.amount > 1000000 and (tg_op = 'INSERT' or new.amount is distinct from old.amount) then
    raise exception 'المصروف لازم يبقى مليون جنيه أو أقل.' using errcode = 'P0001', hint = 'amount_too_high';
  end if;
  return new;
end $$;
drop trigger if exists shop_expenses_amount_guard on shop_expenses;
create trigger shop_expenses_amount_guard before insert or update on shop_expenses for each row execute function shop_expenses_amount_guard();

-- Edit an expense: kind, amount, note (owner only, not a deleted one).
create or replace function shop_expense_update(p_expense uuid, p_category text, p_amount int, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare e shop_expenses;
begin
  select * into e from shop_expenses where id = p_expense;
  if e.id is null or e.voided_at is not null then raise exception 'المصروف ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(e.shop_id);
  if not exists (select 1 from acc_categories where shop_id = e.shop_id and key = p_category and active) then
    raise exception 'اختار نوع المصروف.' using errcode = 'P0001';
  end if;
  if coalesce(p_amount, 0) < 1 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  update shop_expenses set category = p_category, amount = p_amount, note = left(trim(coalesce(p_note, '')), 120) where id = p_expense;
end $$;

do $$
declare f text;
begin
  foreach f in array array['shop_hours_sync()', 'shop_services_price_guard()', 'shop_expenses_amount_guard()', 'shop_hours_text(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function shop_expense_update(uuid, text, int, text) from public, anon;
    grant execute on function shop_expense_update(uuid, text, int, text) to authenticated;
  end if;
end $$;
