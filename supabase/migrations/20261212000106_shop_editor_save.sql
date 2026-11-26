-- One transaction for a shop's edited details, price list, and weekly hours.
create function shop_editor_save(p_shop uuid, p_name text, p_area text, p_offer text,
                                 p_prices jsonb, p_week jsonb, p_custom jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare entry jsonb; service_key text; duration int; service_name text; service_price int;
begin
  perform require_owner(p_shop);
  perform 1 from shops where id = p_shop for update;
  for entry in select * from jsonb_array_elements(p_custom) loop
    service_key := entry->>'key';
    duration := (entry->>'duration')::int;
    service_name := trim(coalesce(entry->>'name', ''));
    service_price := (entry->>'price')::int;
    if length(service_name) not between 2 and 40 or duration is null or duration not between 5 and 240 then
      raise exception 'راجع اسم الخدمة ومدتها.' using errcode = 'P0001', hint = 'bad_service_details';
    end if;
    if service_price is null or service_price < 1 then
      raise exception 'اكتب سعر الخدمة.' using errcode = 'P0001', hint = 'bad_price';
    end if;
    if service_key is null then
      perform shop_service_add(p_shop, service_name, service_price, duration);
    else
      update service_catalog set name = service_name, duration_min = duration, base_price = service_price
      where key = service_key and shop_id = p_shop and chair_id is null;
      if not found then
        raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001', hint = 'bad_service_details';
      end if;
    end if;
  end loop;
  perform shop_edit(p_shop, p_name, p_area, null, p_offer, p_prices);
  if p_week is not null then
    perform shop_hours_set(p_shop, p_week);
    update shops set hours = '' where id = p_shop;
  end if;
end $$;

-- Keep old hours text only for shops that have no weekly schedule.
update shops set hours = '' where hours <> '' and exists
  (select 1 from shop_hours h where h.shop_id = shops.id);

create function shop_editor_value_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'shop_expenses' then
    if new.amount > 1000000 then
      raise exception 'أقصى مصروف مليون جنيه.' using errcode = 'P0001', hint = 'expense_amount_limit';
    end if;
  elsif new.price > 5000 then
    raise exception 'أقصى سعر للخدمة ٥٬٠٠٠ جنيه.' using errcode = 'P0001', hint = 'service_price_limit';
  end if;
  return new;
end $$;

create trigger shop_editor_price_guard before insert or update of price on shop_services
  for each row execute function shop_editor_value_guard();
create trigger shop_editor_expense_guard before insert or update of amount on shop_expenses
  for each row execute function shop_editor_value_guard();

create function shop_expense_update(p_expense uuid, p_amount int, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare e shop_expenses;
begin
  select * into e from shop_expenses where id = p_expense for update;
  if e.id is null or e.voided_at is not null then
    raise exception 'المصروف ده مش موجود.' using errcode = 'P0001', hint = 'expense_unavailable';
  end if;
  perform require_owner(e.shop_id);
  if coalesce(p_amount, 0) < 1 then
    raise exception 'اكتب المبلغ.' using errcode = 'P0001';
  end if;
  update shop_expenses set amount = p_amount, note = left(trim(coalesce(p_note, '')), 120) where id = e.id;
  update acc_ledger set amount = p_amount, note = left(trim(coalesce(p_note, '')), 120)
    where expense_id = e.id and voided_at is null;
end $$;

create function shop_expense_restore(p_expense uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e shop_expenses;
begin
  select * into e from shop_expenses where id = p_expense for update;
  if e.id is null then raise exception 'المصروف ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(e.shop_id);
  if e.voided_at is null or e.voided_by is distinct from auth.uid() or e.voided_at < now() - interval '15 seconds' then
    raise exception 'مهلة التراجع خلصت.' using errcode = 'P0001';
  end if;
  update shop_expenses set voided_at = null, voided_by = null where id = e.id;
  update acc_ledger set voided_at = null, voided_by = null, void_reason = ''
    where expense_id = e.id and voided_at = e.voided_at and voided_by = e.voided_by;
end $$;

revoke execute on function shop_editor_value_guard(), shop_editor_save(uuid,text,text,text,jsonb,jsonb,jsonb),
  shop_expense_update(uuid,int,text), shop_expense_restore(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function shop_editor_save(uuid,text,text,text,jsonb,jsonb,jsonb),
      shop_expense_update(uuid,int,text), shop_expense_restore(uuid) to authenticated;
  end if;
end $$;
