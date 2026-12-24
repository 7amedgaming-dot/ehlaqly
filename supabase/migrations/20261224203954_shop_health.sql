-- Admin 4.0 (4.5a): a health score from 0 to 100 for every working shop, with what it lost points for. For follow-up only:
-- nothing here warns, hides or freezes a shop, and the shop never sees it. Weights approved by the owner on 2026-12-24.

create function shop_health_weights() returns jsonb
language sql stable security definer set search_path = public as $$
  select '{"activity":20,"regular":15,"reply":15,"profile":15,"volume":10,"rating":10,"plan":10,"complaints":5}'::jsonb
    || coalesce((select value from app_settings where key = 'shop_health'), '{}'::jsonb)
$$;

create function admin_shop_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare w jsonb := shop_health_weights(); today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (with live as materialized (
      select s.id, s.name, s.area, s.owner_id, (s.created_at at time zone 'Africa/Cairo')::date > today - 14 as fresh,
             coalesce(cardinality(s.photos), 0) > 0 as photos,
             exists (select 1 from shop_services v where v.shop_id = s.id and v.active and v.price > 0) as services,
             s.governorate is not null and location_listed(s.location_status)
               and exists (select 1 from shop_hours h where h.shop_id = s.id and not h.closed) as place,
             sub_state(s.id) as state,
             -- a next period already paid is not a shop about to leave
             (select case when e.status = 'trial' then e.trial_ends_at else e.period_end end < now() + interval '7 days'
                       and not exists (select 1 from invoices i where i.id = e.next_plan_invoice and i.status = 'paid')
                from effective_subscription(s.id, now()) e) as ending
      from shops s
      where s.deleted_at is null and s.is_verified and not s.admin_suspended and not s.admin_hidden and s.branch_status = 'active'
        and coalesce(s.approval_status, '') not in ('held', 'refused', 'resubmitted') and not is_test_shop(s.id)
    ), work as materialized (   -- one row per accepted booking (a group is one) or invoice; a request the shop did not take is not its work
      select t.shop_id, coalesce(t.group_id, t.id) as id, (min(t.created_at) at time zone 'Africa/Cairo')::date as day, true as counted
      from tickets t where t.created_at > now() - interval '32 days'
        and (t.confirmed_at is not null or t.status not in ('requested', 'rejected', 'expired', 'cancelled'))
      group by 1, 2
      union all   -- the invoice of a booking marks the day, without being counted twice
      select r.shop_id, r.id, (r.created_at at time zone 'Africa/Cairo')::date, r.ticket_id is null
      from receipts r where r.created_at > now() - interval '32 days' and r.kind = 'sale' and r.voided_at is null
    ), used as (
      select shop_id, today - max(day) as days, count(distinct day) filter (where day > today - 30)::int as busy,
             count(*) filter (where counted and day > today - 30)::int as n
      from work where day >= today - 30 group by 1
    ), reply as (   -- a rejection, an automatic yes and another proposed time are all answers
      select q.shop_id, count(*)::int as asked, count(*) filter (where q.result = 'expired'
               and not exists (select 1 from tickets t where coalesce(t.group_id, t.id) = q.booking_id and t.proposed_at is not null))::int as missed
      from booking_quality_rows(now() - interval '30 days', now(), null, null) q
      where q.accepted or q.result in ('rejected', 'expired') group by 1
    ), stars as (
      select shop_id, avg(stars) as avg from reviews where not hidden and created_at > now() - interval '90 days' group by 1 having count(*) >= 3
    ), part as (   -- got = 0 to 1; null = no data, so its weight goes to the other parts
      select l.id, p.key, p.weight, p.got::numeric as got, p.n from live l
      left join used u on u.shop_id = l.id left join reply r on r.shop_id = l.id left join stars a on a.shop_id = l.id
      cross join lateral (select count(*)::int as open from support_tickets t where t.stage not in ('resolved', 'closed')
        and (t.requester = l.owner_id or t.requester in (select c.profile_id from chairs c where c.shop_id = l.id))) c
      cross join lateral (values
        ('activity', (w ->> 'activity')::numeric, case when u.days is null then 0 when u.days <= 3 then 1 when u.days <= 7 then 0.75 when u.days <= 14 then 0.4 else 0.15 end, u.days::numeric),
        ('regular', (w ->> 'regular')::numeric, least(coalesce(u.busy, 0) / 20.0, 1), coalesce(u.busy, 0)),
        ('reply', (w ->> 'reply')::numeric, 1 - r.missed::numeric / r.asked, r.missed),
        ('services', (w ->> 'profile')::numeric / 3, l.services::int, null),
        ('photos', (w ->> 'profile')::numeric / 3, l.photos::int, null),
        ('place', (w ->> 'profile')::numeric / 3, l.place::int, null),
        ('volume', (w ->> 'volume')::numeric, least(coalesce(u.n, 0) / 30.0, 1), coalesce(u.n, 0)),
        ('rating', (w ->> 'rating')::numeric, case when a.avg is not null then greatest(least((a.avg - 3) / 1.5, 1), 0) end, round(a.avg, 1)),
        ('plan_' || l.state, (w ->> 'plan')::numeric, case l.state when 'active' then 1 when 'trial' then 0.7 when 'grace' then 0.3 when 'ended' then 0 end, null),
        ('complaints', (w ->> 'complaints')::numeric, case when c.open = 0 then 1 when c.open = 1 then 0.6 else 0 end, c.open)
      ) p(key, weight, got, n)
    ), total as (
      select id, sum(weight) filter (where got is not null) as base, round(100 * sum(weight * got) / nullif(sum(weight) filter (where got is not null), 0))::int as score
      from part group by 1
    ), graded as (
      select l.id, l.name, l.area, case when not l.fresh then t.score end as score,
        case when l.fresh then 'new'
             when t.score < 60 and (l.state = 'grace' or l.state in ('active', 'trial') and l.ending) then 'risk'
             when t.score < 40 or u.days is null then 'inactive'
             when t.score < 60 then 'watch' when t.score < 80 then 'stable' else 'great' end as band,
        case when l.fresh then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('key', p.key, 'n', p.n, 'lost', p.lost) order by p.lost desc, p.key)
          from (select key, n, round(100 * weight * (1 - got) / t.base)::int as lost from part where part.id = l.id and got is not null) p where p.lost > 0), '[]'::jsonb) end as reasons
      from live l join total t on t.id = l.id left join used u on u.shop_id = l.id where l.fresh or t.score is not null
    )
    -- shortcut: every shop in one answer, page it on the server past about 1,000 shops
    select jsonb_build_object('weights', w, 'can_edit', platform_can('platform'),
      'items', coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'area', g.area, 'score', g.score, 'band', g.band, 'reasons', g.reasons,
          'staff', f.full_name, 'next', c.next_follow_up) order by g.score nulls last, g.name), '[]'::jsonb))
    from graded g left join shop_crm c on c.shop_id = g.id left join profiles f on f.id = c.owner_staff);
end $$;

create function admin_shop_health_save(p_weights jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k constant text[] := array['activity', 'regular', 'reply', 'profile', 'volume', 'rating', 'plan', 'complaints'];
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_weights is null or jsonb_typeof(p_weights) <> 'object' or exists (select 1 from unnest(k) x where coalesce(p_weights ->> x, '') !~ '^[0-9]{1,3}$')
     or exists (select 1 from jsonb_object_keys(p_weights) x where not x = any (k)) then
    raise exception 'اكتب كل الأرقام صح.' using errcode = 'P0001', hint = 'bad_settings';
  end if;
  if (select sum((p_weights ->> x)::int) from unnest(k) x) <> 100 then
    raise exception 'مجموع الأوزان لازم يكون 100.' using errcode = 'P0001', hint = 'bad_settings';
  end if;
  insert into app_settings (key, value, updated_at, updated_by)
  values ('shop_health', (select jsonb_object_agg(x, (p_weights ->> x)::int) from unnest(k) x), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

revoke all on function shop_health_weights() from public, anon, authenticated;
revoke all on function admin_shop_health(), admin_shop_health_save(jsonb) from public, anon;
grant execute on function admin_shop_health(), admin_shop_health_save(jsonb) to authenticated;
