-- B-02: the public shop page opens with one request instead of eight.
-- shop_page_boot(shop) returns every part the page reads on open, each equal to its own call.
-- Security invoker: every part keeps its own checks and grants. A part that fails is left out
-- (a null part is a real null answer) and the page reads it on its own, so one broken part never breaks the page.

create or replace function shop_page_boot(p_shop uuid) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  res jsonb := '{}'::jsonb;
  part jsonb;
  k text;
begin
  foreach k in array array['barbers', 'book_window', 'custom_services', 'extras', 'hours', 'loyalty', 'queue', 'worker_prices'] loop
    begin
      part := case k
        when 'barbers' then shop_barbers(p_shop)
        when 'book_window' then shop_book_window(p_shop)
        when 'custom_services' then shop_custom_services(p_shop)
        when 'extras' then shop_extras(p_shop)
        when 'hours' then shop_hours_get(p_shop)
        when 'loyalty' then shop_loyalty(p_shop)
        when 'queue' then shop_queue_state(p_shop)
        when 'worker_prices' then shop_worker_prices(p_shop)
      end;
      res := res || jsonb_build_object(k, part);
    exception when others then
      null;
    end;
  end loop;
  return res;
end $$;

revoke all on function shop_page_boot(uuid) from public;
grant execute on function shop_page_boot(uuid) to anon, authenticated;
