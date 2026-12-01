-- Master plan R8.5: the shop's logo, shown on the desk and on its invoices.
-- One image in the «shop-photos» bucket (uploaded through /api/shop-photo, which checks the owner).
alter table public.shops add column if not exists logo_url text;

/** The owner sets or removes (null) the shop's logo. Only a link from احلقلي's own photo bucket. */
create or replace function shop_set_logo(p_shop uuid, p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_url is not null and (length(p_url) > 500 or p_url !~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/') then
    raise exception 'الصورة مش مظبوطة.' using errcode = 'P0001';
  end if;
  update shops set logo_url = nullif(p_url, '') where id = p_shop;
end $$;

do $$ begin
  revoke all on function shop_set_logo(uuid, text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    -- browser roles read listed columns of shops only (20261123000000_hide_invite_codes): the logo is public
    execute 'grant select (logo_url) on public.shops to anon, authenticated';
    execute 'revoke all on function shop_set_logo(uuid, text) from anon';
    execute 'grant execute on function shop_set_logo(uuid, text) to authenticated';
  end if;
end $$;
