-- Phase 10, part 1 (master plan R17.1, R17.6):
-- * The worker record: phone, photo, job, hire date, a short staff code, and a status (active / on leave /
--   stopped / left) with the day it started. No documents. A worker who left keeps their history.
-- * An advance paid back in instalments: the advance is paid now (from a money account), and one deduction per
--   month is written for the next months, so each month's statement takes its share.
-- * Tips per worker for a month: the tips on invoices by that worker (the line's worker, else the invoice's).

alter table acc_staff add column if not exists phone text check (phone is null or phone ~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$');
alter table acc_staff add column if not exists photo_url text check (photo_url is null or photo_url ~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/');
alter table acc_staff add column if not exists job text not null default '' check (length(job) <= 40);
alter table acc_staff add column if not exists hire_date date;
alter table acc_staff add column if not exists code text check (code is null or code ~ '^[A-Za-z0-9-]{1,12}$');
alter table acc_staff add column if not exists status text not null default 'active' check (status in ('active', 'leave', 'stopped', 'left'));
alter table acc_staff add column if not exists status_since date;
create unique index if not exists acc_staff_code on acc_staff (shop_id, code) where code is not null;

/** Owner: the worker's record and status. */
create or replace function acc_staff_profile_set(p_chair uuid, p_phone text, p_job text, p_hire date, p_code text, p_photo text, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c chairs; s acc_staff; ph text := clean_phone(p_phone);
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if coalesce(p_status, 'active') not in ('active', 'leave', 'stopped', 'left') then raise exception 'الحالة مش مظبوطة.' using errcode = 'P0001'; end if;
  if nullif(trim(coalesce(p_phone, '')), '') is not null and ph is null then raise exception 'رقم الموبايل مش مظبوط.' using errcode = 'P0001'; end if;
  if p_hire is not null and p_hire > (now() at time zone 'Africa/Cairo')::date then raise exception 'تاريخ التعيين لسه ماجاش.' using errcode = 'P0001'; end if;
  if nullif(trim(coalesce(p_code, '')), '') is not null and trim(p_code) !~ '^[A-Za-z0-9-]{1,12}$' then
    raise exception 'الكود حروف إنجليزي وأرقام لحد ١٢.' using errcode = 'P0001';
  end if;
  if p_photo is not null and (length(p_photo) > 500 or p_photo !~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/') then
    raise exception 'ارفع الصورة الأول.' using errcode = 'P0001';
  end if;
  insert into acc_staff (chair_id, shop_id) values (c.id, c.shop_id) on conflict (chair_id) do nothing;
  select * into s from acc_staff where chair_id = c.id for update;
  update acc_staff set phone = ph, job = left(trim(coalesce(p_job, '')), 40), hire_date = p_hire,
    code = nullif(trim(coalesce(p_code, '')), ''), photo_url = p_photo, status = coalesce(p_status, 'active'),
    status_since = case when coalesce(p_status, 'active') is distinct from s.status then (now() at time zone 'Africa/Cairo')::date else s.status_since end,
    updated_at = now()
  where chair_id = c.id returning * into s;
  return to_jsonb(s) - 'rates';
end $$;

/** Owner: the records of all the shop's workers. */
create or replace function acc_staff_profiles(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return coalesce((select jsonb_agg(jsonb_build_object('chair_id', c.id, 'barber', c.barber_name, 'linked', c.profile_id is not null,
      'phone', s.phone, 'job', coalesce(s.job, ''), 'hire_date', s.hire_date, 'code', s.code, 'photo_url', s.photo_url,
      'status', coalesce(s.status, 'active'), 'status_since', s.status_since) order by c.position)
    from chairs c left join acc_staff s on s.chair_id = c.id where c.shop_id = p_shop), '[]'::jsonb);
end $$;

/** Owner: an advance paid now and taken back over p_months months (R17.6). */
create or replace function acc_staff_advance_plan(p_chair uuid, p_amount numeric, p_months int, p_account uuid default null, p_note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare c chairs; adv uuid; each_ numeric; left_ numeric; k int; mk text; base date := date_trunc('month', now() at time zone 'Africa/Cairo')::date;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  if p_months is null or p_months not between 1 and 24 then raise exception 'عدد الشهور من ١ لـ ٢٤.' using errcode = 'P0001'; end if;
  adv := acc_staff_move(p_chair, 'advance', p_amount, month_key(now()), p_account, coalesce(nullif(trim(p_note), ''), 'سلفة بالتقسيط'));
  each_ := floor(p_amount * 100 / p_months) / 100;
  left_ := round(p_amount, 2);
  for k in 1 .. p_months loop
    mk := to_char(base + make_interval(months => k), 'YYYY-MM');
    perform acc_staff_move(p_chair, 'deduction', case when k = p_months then left_ else each_ end, mk, null,
                           format('قسط %s من %s', k, p_months));
    left_ := left_ - each_;
  end loop;
  return adv;
end $$;

/** Owner: each worker's tips for a month (R17.6). */
create or replace function acc_staff_tips(p_shop uuid, p_month text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz; t1 timestamptz;
begin
  perform require_owner(p_shop);
  if p_month !~ '^\d{4}-\d{2}$' then raise exception 'الشهر مش مظبوط.' using errcode = 'P0001'; end if;
  t0 := (to_date(p_month, 'YYYY-MM')::timestamp at time zone 'Africa/Cairo');
  t1 := ((to_date(p_month, 'YYYY-MM') + interval '1 month')::timestamp at time zone 'Africa/Cairo');
  return coalesce((select jsonb_object_agg(b, a) from (
    select coalesce(nullif(r.items -> 0 ->> 'worker', ''), nullif(r.barber, ''), 'من غير اسم') b, sum(r.tip) a
    from receipts r where r.shop_id = p_shop and r.voided_at is null and r.tip > 0 and r.created_at >= t0 and r.created_at < t1
    group by 1) x), '{}'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['acc_staff_profile_set(uuid, text, text, date, text, text, text)', 'acc_staff_profiles(uuid)',
                           'acc_staff_advance_plan(uuid, numeric, int, uuid, text)', 'acc_staff_tips(uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
