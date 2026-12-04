-- NEW-08.C: classify every new sale without rewriting historical invoice source values.
alter table receipts add column source_kind text check (source_kind in ('booking', 'direct'));

create function receipts_set_source_kind() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.return_of is not null then
    select r.source_kind into new.source_kind from receipts r
    where r.id = new.return_of and r.shop_id = new.shop_id;
  elsif new.ticket_id is not null then
    new.source_kind := case
      when exists (select 1 from tickets t where t.id = new.ticket_id and t.shop_id = new.shop_id and t.source = 'app')
      then 'booking' else 'direct' end;
  else
    -- Old POS clients still send the legacy keys. A manually recorded app sale remains supported.
    new.source_kind := case new.source when 'app' then 'booking' else 'direct' end;
  end if;
  return new;
end $$;
revoke all on function receipts_set_source_kind() from public, anon, authenticated;
create trigger receipts_source_kind before insert on receipts
for each row execute function receipts_set_source_kind();
