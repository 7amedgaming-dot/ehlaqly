-- Location 2.0 fix: a shop opened with its place in one step (register_shop, or register_owner + shop_set_place in the
-- same transaction) wrote two log lines at the same moment, «create → legacy» then «owner → ok». A place change in the
-- transaction that created the shop now completes the «create» line instead. Live version: 20261212000358.
create or replace function shops_location_log_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.lat is not distinct from old.lat and new.lng is not distinct from old.lng
     and new.location_status is not distinct from old.location_status then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    -- now() is the transaction start: a «create» line with it was written by this same transaction
    update shop_location_log set to_status = new.location_status, to_lat = new.lat, to_lng = new.lng, note = new.location_note
      where shop_id = new.id and action = 'create' and at = now();
    if found then return new; end if;
  end if;
  insert into shop_location_log (shop_id, actor, action, from_status, to_status, from_lat, from_lng, to_lat, to_lng, note)
  values (new.id, auth.uid(), case when tg_op = 'INSERT' then 'create' else coalesce(nullif(current_setting('ehlaqly.loc_action', true), ''), 'update') end,
          case when tg_op = 'UPDATE' then old.location_status end, new.location_status,
          case when tg_op = 'UPDATE' then old.lat end, case when tg_op = 'UPDATE' then old.lng end, new.lat, new.lng, new.location_note);
  return new;
end $$;

do $$ begin
  revoke all on function shops_location_log_trg() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function shops_location_log_trg() from anon, authenticated;
  end if;
end $$;
