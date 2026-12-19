-- LP3-07 (owner approved the public MEDIA ZONE catalog, 2026-12-19): the orderable marketing packages for the
-- landing page, readable without signing in. Same rows and fields as marketing_offers_list(), which stays
-- signed-in only for the barber's order screen. Prices are the ones the admin sets in marketing_offers.
create or replace function marketing_offers_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', key, 'kind', kind, 'tier', tier, 'price_egp', price_egp,
           'duration_days', duration_days, 'ad_value_egp', ad_value_egp) order by sort, key), '[]'::jsonb)
  from marketing_offers where orderable;
$$;
revoke all on function marketing_offers_public() from public;
grant execute on function marketing_offers_public() to anon, authenticated;
