-- Two fixes found in the review of the phase PRs (2026-12-02).
--
-- 1. A shop that pays during its free month lost the rest of it: settle_invoice started the paid period now
--    and cleared trial_ends_at. Free months earned through referrals (shop_rewards_apply adds them to a
--    running trial) were lost the same way. Now the paid period starts when the trial ends.
-- 2. The shop's activity log showed staff pay (acc_staff rows, chairs.commission_pct) to every role with
--    «audit», also the manager, who has no «money» right. Now those values are left out unless the reader
--    may see money.

-- live version: 20261212000148_referral_rewards_and_promo_codes; the paid period starts after a running trial
create or replace function settle_invoice(p_invoice uuid, p_ok boolean, p_provider_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices; st text; cur subscriptions; frm timestamptz;
begin
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  if inv.status <> 'pending' then return; end if;
  if not p_ok then
    update invoices set status = 'failed', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref) where id = inv.id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'warn', 'الدفع ماتمش',
      'جرّب تاني أو استخدم طريقة دفع تانية. باقتك ما اتغيرتش.');
    return;
  end if;
  st := sub_state(inv.shop_id);
  select * into cur from subscriptions where shop_id = inv.shop_id for update;
  -- A renewal or a paid plan starts after the current paid period, a payment during the free month after the
  -- free month (with any reward months added to it); an ended plan starts now.
  frm := case when st in ('active', 'grace') and cur.period_end is not null then greatest(now(), cur.period_end)
              when st = 'trial' and cur.trial_ends_at is not null then greatest(now(), cur.trial_ends_at)
              else now() end;
  update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
                      period_start = frm, period_end = add_period(frm, inv.cycle)
    where id = inv.id
    returning * into inv;
  insert into subscriptions (shop_id, plan, cycle, status, period_end, auto_renew, renew_approved_at, updated_at)
  values (inv.shop_id, inv.plan, inv.cycle, 'active', add_period(frm, inv.cycle), inv.auto_renew, case when inv.auto_renew then now() end, now())
  on conflict (shop_id) do update set plan = excluded.plan, cycle = excluded.cycle, status = 'active', trial_ends_at = null,
    period_end = excluded.period_end, auto_renew = excluded.auto_renew, renew_approved_at = excluded.renew_approved_at, updated_at = now();
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', 'باقتك اتفعلت.');
  perform shop_invite_reward(inv);
  perform shop_rewards_apply(inv.shop_id);
end $$;

-- live version: 20261212000140_shop_roles_audit_log; staff pay only for a reader with «money»
create or replace function shop_audit_log(p_shop uuid, p_before bigint default null, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare money_ boolean;
begin
  perform require_shop_perm(p_shop, 'audit');
  money_ := shop_can(p_shop, 'money');
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'actor_role', l.actor_role,
            'actor_name', (select full_name from profiles where id = l.actor), 'action', l.action, 'entity', l.entity,
            'entity_id', l.entity_id,
            'before', case when money_ then l.before else l.before - 'commission_pct' end,
            'after', case when money_ then l.after else l.after - 'commission_pct' end,
            'reason', l.reason) order by l.id desc)
    from (select * from audit_log where shop_id = p_shop and (p_before is null or id < p_before)   -- p_before: the last id shown
            and (money_ or entity <> 'acc_staff')
          order by id desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) l), '[]'::jsonb);
end $$;

do $$
begin
  revoke all on function settle_invoice(uuid, boolean, text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function settle_invoice(uuid, boolean, text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function settle_invoice(uuid, boolean, text) from authenticated; end if;
end $$;
