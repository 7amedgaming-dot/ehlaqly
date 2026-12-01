-- Phase 10, part 3 (master plan R17.5): attendance, schedules, lateness, overtime, leave.
-- * Schedules: each worker's working hours per weekday (staff_schedules), and the minutes of grace before a
--   check-in counts as late (acc_settings.late_grace_min, 10 by default).
-- * Attendance: check in / out as before (staff_check). The owner may fix a forgotten check-out or add a day,
--   with a reason; each fix goes to the activity log.
-- * Leave (staff_leaves): annual / sick / unpaid / other, from a day to a day; requested (by the worker, part 4)
--   or added by the owner as approved; the owner approves or refuses with a reason.
-- * The month's attendance report per worker: days present, late days and minutes, overtime minutes, leave days,
--   absent days (a scheduled day in the past with no attendance and no approved leave).

create table if not exists staff_schedules (
  chair_id uuid not null references chairs (id) on delete cascade,
  shop_id uuid not null references shops (id) on delete cascade,
  dow int not null check (dow between 0 and 6),      -- 0 = Sunday
  starts time not null,
  ends time not null check (ends > starts),
  primary key (chair_id, dow)
);
alter table staff_schedules enable row level security;

alter table acc_settings add column if not exists late_grace_min int not null default 10 check (late_grace_min between 0 and 120);

create table if not exists staff_leaves (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  chair_id uuid not null references chairs (id) on delete cascade,
  kind text not null check (kind in ('annual', 'sick', 'unpaid', 'other')),
  from_day date not null,
  to_day date not null check (to_day >= from_day and to_day - from_day <= 90),
  note text not null default '' check (length(note) <= 200),
  status text not null default 'requested' check (status in ('requested', 'approved', 'refused')),
  decided_by uuid references profiles (id),
  decided_at timestamptz,
  decide_note text not null default '' check (length(decide_note) <= 200),
  requested_by uuid references profiles (id),
  created_at timestamptz not null default now()
);
create index if not exists staff_leaves_chair on staff_leaves (chair_id, from_day);
alter table staff_leaves enable row level security;

/** Owner: a worker's weekly schedule. p_days: [{dow, starts 'HH:MM', ends 'HH:MM'}]; an empty list clears it. */
create or replace function staff_schedule_set(p_chair uuid, p_days jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c chairs; d jsonb;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if p_days is null or jsonb_typeof(p_days) <> 'array' or jsonb_array_length(p_days) > 7 then raise exception 'المواعيد مش مظبوطة.' using errcode = 'P0001'; end if;
  delete from staff_schedules where chair_id = c.id;
  for d in select * from jsonb_array_elements(p_days) loop
    if coalesce(d->>'dow', '') !~ '^[0-6]$' or coalesce(d->>'starts', '') !~ '^\d{2}:\d{2}$' or coalesce(d->>'ends', '') !~ '^\d{2}:\d{2}$'
       or (d->>'ends')::time <= (d->>'starts')::time then
      raise exception 'المواعيد مش مظبوطة.' using errcode = 'P0001';
    end if;
    insert into staff_schedules (chair_id, shop_id, dow, starts, ends) values (c.id, c.shop_id, (d->>'dow')::int, (d->>'starts')::time, (d->>'ends')::time)
    on conflict (chair_id, dow) do update set starts = excluded.starts, ends = excluded.ends;
  end loop;
  return coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'starts', to_char(starts, 'HH24:MI'), 'ends', to_char(ends, 'HH24:MI')) order by dow)
                   from staff_schedules where chair_id = c.id), '[]'::jsonb);
end $$;

/** Owner: fix or add an attendance day (a forgotten check-out), with a reason; logged. */
create or replace function staff_attendance_fix(p_chair uuid, p_in timestamptz, p_out timestamptz, p_reason text, p_attendance uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare c chairs; a attendance;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if c.profile_id is null then raise exception 'الحلاق ده مالوش حساب، فمبيسجلش حضور.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'اكتب سبب التعديل.' using errcode = 'P0001'; end if;
  if p_in is null or p_in > now() or (p_out is not null and (p_out <= p_in or p_out > now() or p_out - p_in > interval '20 hours')) then
    raise exception 'المواعيد مش مظبوطة.' using errcode = 'P0001';
  end if;
  if p_attendance is null then
    insert into attendance (shop_id, chair_id, profile_id, in_at, out_at) values (c.shop_id, c.id, c.profile_id, p_in, p_out) returning * into a;
    perform audit_write(c.shop_id, 'attendance.add', 'attendance', a.id::text, null, jsonb_build_object('in', p_in, 'out', p_out, 'worker', c.barber_name), trim(p_reason));
  else
    select * into a from attendance where id = p_attendance and shop_id = c.shop_id and profile_id = c.profile_id for update;
    if a.id is null then raise exception 'اليوم ده مش موجود.' using errcode = 'P0001'; end if;
    update attendance set in_at = p_in, out_at = p_out where id = a.id;
    perform audit_write(c.shop_id, 'attendance.fix', 'attendance', a.id::text, jsonb_build_object('in', a.in_at, 'out', a.out_at),
                        jsonb_build_object('in', p_in, 'out', p_out, 'worker', c.barber_name), trim(p_reason));
  end if;
end $$;

/** Owner: add a leave (approved at once). */
create or replace function staff_leave_add(p_chair uuid, p_kind text, p_from date, p_to date, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare c chairs; id_ uuid;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if p_kind not in ('annual', 'sick', 'unpaid', 'other') then raise exception 'نوع الإجازة مش مظبوط.' using errcode = 'P0001'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 90 then raise exception 'التواريخ مش مظبوطة.' using errcode = 'P0001'; end if;
  insert into staff_leaves (shop_id, chair_id, kind, from_day, to_day, note, status, decided_by, decided_at, requested_by)
  values (c.shop_id, c.id, p_kind, p_from, p_to, left(trim(coalesce(p_note, '')), 200), 'approved', auth.uid(), now(), auth.uid())
  returning id into id_;
  return id_;
end $$;

/** Owner: approve or refuse a requested leave (a refusal needs a reason). */
create or replace function staff_leave_decide(p_leave uuid, p_ok boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare l staff_leaves;
begin
  select * into l from staff_leaves where id = p_leave for update;
  if l.id is null then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(l.shop_id);
  if l.status <> 'requested' then raise exception 'الطلب ده اتردّ عليه.' using errcode = 'P0001'; end if;
  if not p_ok and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'اكتب سبب الرفض.' using errcode = 'P0001'; end if;
  update staff_leaves set status = case when p_ok then 'approved' else 'refused' end, decided_by = auth.uid(), decided_at = now(),
    decide_note = left(trim(coalesce(p_note, '')), 200) where id = l.id;
  perform notify_user((select profile_id from chairs where id = l.chair_id), l.shop_id, case when p_ok then 'ok' else 'warn' end,
    case when p_ok then 'الإجازة اتوافق عليها' else 'الإجازة اترفضت' end,
    format('من %s لـ %s', l.from_day, l.to_day) || case when p_ok then '' else ': ' || trim(p_note) end);
end $$;

/** Owner: the month's attendance per worker, with the schedules and the leaves. */
create or replace function staff_attendance_report(p_shop uuid, p_month text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m0 date; m1 date; today date := (now() at time zone 'Africa/Cairo')::date; grace int;
begin
  perform require_owner(p_shop);
  if coalesce(p_month, '') !~ '^\d{4}-\d{2}$' then raise exception 'الشهر مش مظبوط.' using errcode = 'P0001'; end if;
  m0 := (p_month || '-01')::date; m1 := (m0 + interval '1 month')::date;
  select coalesce(late_grace_min, 10) into grace from acc_settings where shop_id = p_shop;
  grace := coalesce(grace, 10);
  return coalesce((select jsonb_agg(x order by (x->>'position')::int) from (
    select jsonb_build_object('chair_id', c.id, 'barber', c.barber_name, 'position', c.position, 'linked', c.profile_id is not null,
      'schedule', coalesce((select jsonb_agg(jsonb_build_object('dow', s.dow, 'starts', to_char(s.starts, 'HH24:MI'), 'ends', to_char(s.ends, 'HH24:MI')) order by s.dow)
                            from staff_schedules s where s.chair_id = c.id), '[]'::jsonb),
      'days', (select count(distinct (a.in_at at time zone 'Africa/Cairo')::date) from attendance a
               where a.shop_id = p_shop and a.profile_id = c.profile_id and (a.in_at at time zone 'Africa/Cairo')::date >= m0 and (a.in_at at time zone 'Africa/Cairo')::date < m1),
      'late_days', (select count(*) from attendance a join staff_schedules s on s.chair_id = c.id and s.dow = extract(dow from a.in_at at time zone 'Africa/Cairo')::int
               where a.shop_id = p_shop and a.profile_id = c.profile_id and (a.in_at at time zone 'Africa/Cairo')::date >= m0 and (a.in_at at time zone 'Africa/Cairo')::date < m1
                 and (a.in_at at time zone 'Africa/Cairo')::time > s.starts + make_interval(mins => grace)),
      'late_min', (select coalesce(sum(extract(epoch from (a.in_at at time zone 'Africa/Cairo')::time - s.starts) / 60), 0)::int
               from attendance a join staff_schedules s on s.chair_id = c.id and s.dow = extract(dow from a.in_at at time zone 'Africa/Cairo')::int
               where a.shop_id = p_shop and a.profile_id = c.profile_id and (a.in_at at time zone 'Africa/Cairo')::date >= m0 and (a.in_at at time zone 'Africa/Cairo')::date < m1
                 and (a.in_at at time zone 'Africa/Cairo')::time > s.starts + make_interval(mins => grace)),
      'overtime_min', (select coalesce(sum(greatest(extract(epoch from (a.out_at - a.in_at)) / 60 - extract(epoch from (s.ends - s.starts)) / 60, 0)), 0)::int
               from attendance a join staff_schedules s on s.chair_id = c.id and s.dow = extract(dow from a.in_at at time zone 'Africa/Cairo')::int
               where a.shop_id = p_shop and a.profile_id = c.profile_id and a.out_at is not null
                 and (a.in_at at time zone 'Africa/Cairo')::date >= m0 and (a.in_at at time zone 'Africa/Cairo')::date < m1),
      'open', (select count(*) from attendance a where a.shop_id = p_shop and a.profile_id = c.profile_id and a.out_at is null
               and (a.in_at at time zone 'Africa/Cairo')::date < today),
      'leave_days', (select coalesce(sum(least(l.to_day, m1 - 1) - greatest(l.from_day, m0) + 1), 0) from staff_leaves l
               where l.chair_id = c.id and l.status = 'approved' and l.to_day >= m0 and l.from_day < m1),
      'absent_days', (select count(*) from generate_series(m0, least(m1 - 1, today - 1), interval '1 day') g(d)
               join staff_schedules s on s.chair_id = c.id and s.dow = extract(dow from g.d)::int
               where c.profile_id is not null
                 and not exists (select 1 from attendance a where a.shop_id = p_shop and a.profile_id = c.profile_id and (a.in_at at time zone 'Africa/Cairo')::date = g.d::date)
                 and not exists (select 1 from staff_leaves l where l.chair_id = c.id and l.status = 'approved' and g.d::date between l.from_day and l.to_day)),
      'leaves', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'from', l.from_day, 'to', l.to_day, 'status', l.status, 'note', l.note, 'decide_note', l.decide_note) order by l.from_day desc)
               from staff_leaves l where l.chair_id = c.id and l.to_day >= m0 - 60), '[]'::jsonb),
      'records', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'in', a.in_at, 'out', a.out_at) order by a.in_at desc)
               from attendance a where a.shop_id = p_shop and a.profile_id = c.profile_id and (a.in_at at time zone 'Africa/Cairo')::date >= m0 and (a.in_at at time zone 'Africa/Cairo')::date < m1), '[]'::jsonb)
    ) x
    from chairs c where c.shop_id = p_shop) y), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['staff_schedule_set(uuid, jsonb)', 'staff_attendance_fix(uuid, timestamptz, timestamptz, text, uuid)',
                           'staff_leave_add(uuid, text, date, date, text)', 'staff_leave_decide(uuid, boolean, text)', 'staff_attendance_report(uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
