-- Welcome a new shop owner: one notification in the app and one WhatsApp message, for his first shop only.
-- The app server sends the WhatsApp (src/lib/server/welcome-whatsapp.ts), once BEON_WELCOME_TEMPLATE_ID is set.
create table shop_welcome_messages (
  shop_id uuid primary key references shops(id) on delete cascade,
  created_at timestamptz not null default now(),
  retry_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0
);
create index shop_welcome_messages_queue on shop_welcome_messages(retry_at) where sent_at is null;
alter table shop_welcome_messages enable row level security;
revoke all on shop_welcome_messages from public, anon, authenticated;

create function welcome_new_shop() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  -- a branch or a second shop: he was welcomed already
  if new.owner_id is null or exists (select 1 from shops where owner_id = new.owner_id and id <> new.id) then return new; end if;
  select nullif(split_part(trim(full_name), ' ', 1), '') into who from profiles where id = new.owner_id;
  perform notify_user(new.owner_id, new.id, 'ok', 'أهلًا بيك في احلقلي',
    format('نورتنا%s! محل «%s» اتسجل. ضيف الخدمات والأسعار والمواعيد والصور عشان تستقبل حجوزات.', coalesce(' يا ' || who, ''), new.name));
  insert into shop_welcome_messages (shop_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger shops_welcome after insert on shops for each row execute function welcome_new_shop();

/** The WhatsApp messages to send now. Only a checked phone whose owner agreed to WhatsApp messages (terms 2026-12 and
    later), and only within a day of the sign-up, so a late start never sends old ones. */
create function claim_shop_welcomes() returns jsonb
language sql security definer set search_path = public as $$
  with candidates as (
    select w.shop_id, phone_e164(p.phone) as phone, split_part(trim(p.full_name), ' ', 1) as name, s.name as shop
    from shop_welcome_messages w join shops s on s.id = w.shop_id join profiles p on p.id = s.owner_id
    where w.sent_at is null and w.retry_at <= now() and w.created_at > now() - interval '1 day'
      and s.deleted_at is null and p.deleted_at is null and p.suspended_at is null
      and p.phone_verified and p.phone is not null and p.terms_version >= '2026-12'
    order by w.retry_at limit 10 for update of w skip locked
  ), claimed as (
    update shop_welcome_messages w set attempts = w.attempts + 1, retry_at = now() + interval '1 hour'
    from candidates c where w.shop_id = c.shop_id returning w.shop_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.shop_id, 'phone', c.phone, 'name', c.name, 'shop', c.shop)), '[]'::jsonb)
  from claimed join candidates c using (shop_id)
$$;

create function finish_shop_welcome(p_shop uuid) returns void
language sql security definer set search_path = public as $$
  update shop_welcome_messages set sent_at = now() where shop_id = p_shop and sent_at is null
$$;

revoke execute on function welcome_new_shop(), claim_shop_welcomes(), finish_shop_welcome(uuid) from public, anon, authenticated;
grant execute on function claim_shop_welcomes(), finish_shop_welcome(uuid) to service_role;
