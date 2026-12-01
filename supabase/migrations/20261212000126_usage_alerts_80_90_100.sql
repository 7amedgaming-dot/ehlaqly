-- Plan usage alerts at 80%, 90% and 100% of the monthly accepted-request limit (owner's master plan R10.17).
-- Before: 80% and 95%. Copied from the live version (20261116000000_billing); only the alerts change.

/**
 * Reserve p_n tickets (a whole group at once) before creating them. Call with the shop row locked.
 * Returns null and counts them, or the reason for the shop. Warns the owner at 80%, 90% and 100%.
 */
create or replace function take_tickets(p_shop uuid, p_n int, p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public as $$
declare lim int := ticket_limit(p_shop, p_now); used int; mk text := month_key(p_now); owner uuid;
begin
  if p_n < 1 then return null; end if;
  if lim = 0 then
    return 'اشتراك المحل في احلقلي خلص. الأدوار الحالية شغالة، بس مينفعش تضيف تذاكر جديدة قبل ما تجدد من «الاشتراك».';
  end if;
  insert into shop_usage (shop_id, month, tickets) values (p_shop, mk, 0) on conflict (shop_id, month) do nothing;
  select tickets into used from shop_usage where shop_id = p_shop and month = mk for update;
  if lim is not null and used + p_n > lim then
    return case when lim - used > 0
      then format('فاضل في باقتك %s تذكرة بس الشهر ده، والطلب محتاج %s. الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».', lim - used, p_n)
      else format('وصلت لحد باقتك الشهري (%s تذكرة). الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».', lim) end;
  end if;
  update shop_usage set tickets = tickets + p_n where shop_id = p_shop and month = mk;
  if lim is not null then
    select owner_id into owner from shops where id = p_shop;
    if used < lim and used + p_n >= lim then
      perform notify_user(owner, p_shop, 'warn', 'باقتك اتملت الشهر ده',
        format('استخدمت %s من %s تذكرة. الطلبات الجديدة مش هتتقبل غير لما ترقّي الباقة أو يبدأ الشهر الجديد.', used + p_n, lim));
    elsif used < lim * 0.9 and used + p_n >= lim * 0.9 then
      perform notify_user(owner, p_shop, 'warn', 'استخدمت 90% من باقتك',
        format('استخدمت %s من %s تذكرة الشهر ده. لما توصل للحد مش هتقدر تضيف تذاكر جديدة.', used + p_n, lim));
    elsif used < lim * 0.8 and used + p_n >= lim * 0.8 then
      perform notify_user(owner, p_shop, 'info', 'استخدمت 80% من باقتك', format('%s من %s تذكرة الشهر ده.', used + p_n, lim));
    end if;
  end if;
  return null;
end $$;

do $$
begin
  revoke all on function take_tickets(uuid, int, timestamptz) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function take_tickets(uuid, int, timestamptz) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function take_tickets(uuid, int, timestamptz) from authenticated; end if;
end $$;
