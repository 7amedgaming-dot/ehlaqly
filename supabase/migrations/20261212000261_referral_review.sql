-- R21.10: block referral cycles and let platform reviewers record decisions without rewriting rewards.
create or replace function shop_apply_referral(p_shop uuid, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare ref shops; me shops;
begin
  perform require_owner(p_shop);
  perform pg_advisory_xact_lock(hashtextextended('ehlaqly:referral-links', 0));
  select * into me from shops where id = p_shop for update;
  if me.referred_by is not null then raise exception 'إنت ضفت كود دعوة قبل كده.' using errcode = 'P0001'; end if;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'paid') then
    raise exception 'كود الدعوة بيتضاف قبل أول دفعة بس.' using errcode = 'P0001';
  end if;
  select * into ref from shops where upper(substr(replace(id::text, '-', ''), 1, 8)) = upper(trim(coalesce(p_code, ''))) and id <> p_shop
    and deleted_at is null;
  if ref.id is null then raise exception 'الكود ده مش مظبوط.' using errcode = 'P0001'; end if;
  if ref.owner_id = me.owner_id then raise exception 'مينفعش تدعي محلك نفسه.' using errcode = 'P0001'; end if;
  if ref.referred_by = me.id then raise exception 'المحل ده إنت اللي دعيته، مينفعش تستخدم كوده.' using errcode = 'P0001'; end if;
  if exists (
    with recursive chain(id, referred_by) as (
      select ref.id, ref.referred_by
      union
      select s.id, s.referred_by from shops s join chain c on s.id = c.referred_by
    ) select 1 from chain where id = me.id
  ) then
    raise exception 'كود الدعوة ده هيعمل حلقة دعوات بين المحلات.' using errcode = 'P0001';
  end if;
  update shops set referred_by = ref.id, referral_invitee_months = referral_invitee_months() where id = p_shop;
  return ref.name;
end $$;

create table referral_reward_reviews (
  reward_id uuid primary key references shop_rewards(id) on delete cascade,
  decision text not null check (decision in ('cleared', 'follow_up')),
  note text not null check (length(note) between 3 and 180),
  reviewed_by uuid references profiles(id) on delete set null,
  reviewed_at timestamptz not null default now()
);
alter table referral_reward_reviews enable row level security;
revoke all on referral_reward_reviews from public, anon, authenticated;
create trigger platform_audit after insert or update on referral_reward_reviews for each row
execute function platform_audit_row('always', 'reward_id');

create function admin_review_referral_reward(p_reward uuid, p_decision text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare why text := btrim(coalesce(p_note, ''));
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_decision is null or p_decision not in ('cleared', 'follow_up') or length(why) not between 3 and 180 then
    raise exception 'اختار نتيجة المراجعة واكتب السبب.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from shop_rewards where id = p_reward) then raise exception 'المكافأة مش موجودة.' using errcode = 'P0001'; end if;
  insert into referral_reward_reviews (reward_id, decision, note, reviewed_by)
  values (p_reward, p_decision, why, auth.uid())
  on conflict (reward_id) do update set decision = excluded.decision, note = excluded.note, reviewed_by = excluded.reviewed_by, reviewed_at = now();
end $$;

create or replace function admin_referral_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object('invitee_months', referral_invitee_months(),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'shop', s.name, 'kind', r.kind, 'months', r.months, 'status', r.status, 'note', r.note, 'at', r.created_at,
      'counterparty', other.name, 'flags', array_remove(array[
        case when other.owner_id = s.owner_id then 'same_owner' end,
        case when payment.egp > 0 and refunded.egp >= payment.egp then 'first_payment_refunded' end
      ], null),
      'review', case when review.reward_id is not null then jsonb_build_object(
        'decision', review.decision, 'note', review.note, 'at', review.reviewed_at) end
    ) order by r.created_at desc, r.id desc)
    from (select * from shop_rewards order by created_at desc, id desc limit 100) r
    join shops s on s.id = r.shop_id
    left join shops other on r.kind in ('invite', 'invited') and other.id::text = r.ref
    left join referral_reward_reviews review on review.reward_id = r.id
    left join lateral (
      select i.id, i.egp from invoices i
      where i.shop_id = case r.kind when 'invited' then r.shop_id when 'invite' then other.id end
        and i.status = 'paid' and i.egp > 0
      order by i.settled_at asc nulls last, i.created_at, i.id limit 1
    ) payment on true
    left join lateral (select sum(f.egp) as egp from plan_refunds f where f.invoice_id = payment.id) refunded on true
    ), '[]'::jsonb));
end $$;

revoke all on function admin_review_referral_reward(uuid,text,text) from public, anon;
grant execute on function admin_review_referral_reward(uuid,text,text) to authenticated;
