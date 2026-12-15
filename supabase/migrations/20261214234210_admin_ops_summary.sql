-- A3.10 part 2: plan/subscription breakdown, urgent tasks and system health for the admin home.
-- Real data only (test shops excluded, deleted shops excluded); counts only, no personal data.
-- Read-only; needs the platform 'stats' permission like admin_stats.
create or replace function admin_ops_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;

  with real_shops as (
    select s.id, s.is_verified, s.location_status, s.approval_status,
           coalesce(su.plan, 'none') as plan, sub_state(s.id) as state
    from shops s
    left join subscriptions su on su.shop_id = s.id
    where s.deleted_at is null and not is_test_shop(s.id)
  )
  select jsonb_build_object(
    'by_plan', coalesce((
      select jsonb_agg(jsonb_build_object(
               'plan', x.plan, 'name', coalesce(p.name, x.plan), 'tier', p.tier,
               'trial', x.trial, 'active', x.active, 'grace', x.grace, 'ended', x.ended, 'total', x.total)
             order by p.tier nulls last, x.plan)
      from (select plan,
                   count(*) filter (where state = 'trial') as trial,
                   count(*) filter (where state = 'active') as active,
                   count(*) filter (where state = 'grace') as grace,
                   count(*) filter (where state in ('ended', 'none')) as ended,
                   count(*) as total
            from real_shops group by plan) x
      left join plans p on p.key = x.plan), '[]'::jsonb),
    'tasks', jsonb_build_object(
      'shops_pending', (select count(*) from real_shops where not is_verified),
      'shops_held', (select count(*) from real_shops where not is_verified and approval_status in ('held', 'refused', 'resubmitted')),
      'payments_waiting', (select count(*) from invoices i where i.status = 'pending' and i.submitted_at is not null and not is_test_shop(i.shop_id)),
      'support_open', (select count(*) from support_tickets t where t.stage not in ('resolved', 'closed')),
      'support_unanswered', (select count(*) from support_tickets t where t.stage not in ('resolved', 'closed') and t.first_response_at is null),
      'location_review', (select count(*) from real_shops where location_status in ('review', 'mismatch', 'invalid', 'missing')),
      'shops_grace', (select count(*) from real_shops where state = 'grace')
    ),
    'health', jsonb_build_object(
      'push_backlog', (select count(*) from notifications n where n.sent_at is null and n.failed_at is null and n.created_at < now() - interval '5 minutes'),
      'push_failed_24h', (select count(*) from notifications n where n.failed_at >= now() - interval '24 hours'),
      'push_sent_24h', (select count(*) from notifications n where n.sent_at >= now() - interval '24 hours'),
      'checked_at', now()
    )
  ) into result;
  return result;
end $$;

revoke all on function admin_ops_summary() from public, anon;
grant execute on function admin_ops_summary() to authenticated;
