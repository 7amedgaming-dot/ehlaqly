-- Subscription V2 for new shops only (#501): the plan catalog follows enrollment.
-- * The owner of an enrolled shop sees the selected V2 offers with the shop's own quotes.
-- * Visitors (no shop, or not the owner) see the V2 offers only once enrollment of new
--   shops is launched; until then, and for every legacy shop, the exact legacy catalog.
-- Enrollment and offers are still empty/locked: every caller keeps today's catalog.
-- The legacy query is copied unchanged from 20261212000338_admin_plans_page.sql.
create or replace function plans_public(p_shop uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare owner_ boolean := p_shop is not null and is_shop_owner(p_shop);
  enrolled boolean := owner_ and subscription_v2.is_v2_shop(p_shop);
  launched boolean := (select g.enroll_new_shops from subscription_v2.release_gate g where g.singleton);
begin
  if enrolled or (not owner_ and coalesce(launched, false)) then
    return (
      select coalesce(jsonb_agg(jsonb_build_object('key', o.plan_key, 'name', s->>'name', 'name_en', s->>'name_en', 'icon', s->>'icon',
               'tier', (s->>'tier')::int, 'mode', s->>'mode', 'monthly_tickets', (s->>'monthly_tickets')::int,
               'max_staff', (s->>'max_staff')::int, 'max_chairs', (s->>'max_chairs')::int,
               'public_listing', (s->>'public_listing')::boolean, 'public_offer', (s->>'public_offer')::boolean,
               'referral_rewards', (s->>'referral_rewards')::boolean,
               'features', s->'features', 'color', s->>'color', 'description', s->>'description',
               -- drafts are stored hidden; a selected offer is public unless its legacy key is hidden
               'signup_hidden', coalesce(lp.signup_hidden, false),
               'month', case when enrolled then plan_quote_for(p_shop, o.plan_key, 'month')
                             else subscription_v2.quote_version(o.plan_key, o.revision, 'month', now()) end,
               'year', case when enrolled then plan_quote_for(p_shop, o.plan_key, 'year')
                            else subscription_v2.quote_version(o.plan_key, o.revision, 'year', now()) end)
             order by (s->>'sort')::int, o.plan_key), '[]'::jsonb)
      from subscription_v2.offer_versions o
      join subscription_v2.plan_versions v on v.plan_key = o.plan_key and v.revision = o.revision
      cross join lateral (select v.snapshot as s) x
      left join plans lp on lp.key = o.plan_key);
  end if;
  return (
  select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'name_en', p.name_en, 'icon', p.icon,
           'tier', p.tier, 'mode', p.mode, 'monthly_tickets', p.monthly_tickets,
           'max_staff', p.max_staff, 'max_chairs', p.max_chairs,
           'public_listing', p.public_listing, 'public_offer', p.public_offer, 'referral_rewards', p.referral_rewards,
           'features', to_jsonb(p.features), 'color', p.color,
           'description', p.description, 'signup_hidden', p.signup_hidden,
           'month', case when p_shop is not null and is_shop_owner(p_shop) then plan_quote_for(p_shop, p.key, 'month') else plan_quote(p.key, 'month') end,
           'year', plan_quote(p.key, 'year')) order by p.sort), '[]'::jsonb)
  from plans p where p.active);
end $$;
