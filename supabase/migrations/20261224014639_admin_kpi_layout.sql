-- Admin 4.0 (4.1ب): each admin's own order and hidden cards on the home page, on every device.
-- A display choice only: the numbers stay behind their own permissions. One row per account, read and written by its owner.
create table admin_prefs (
  user_id uuid primary key references profiles(id) on delete cascade,
  kpi_layout jsonb not null,
  updated_at timestamptz not null default now()
);
alter table admin_prefs enable row level security;
revoke all on admin_prefs from public, anon, authenticated;

-- null = nothing saved yet
create function admin_kpi_layout() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select kpi_layout from admin_prefs where user_id = auth.uid());
end $$;

-- The screen drops card names it does not know, so only the shape and size are checked here.
create function admin_kpi_layout_save(p_layout jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_layout is null or jsonb_typeof(p_layout) <> 'object' or length(p_layout::text) > 2000
     or jsonb_typeof(p_layout->'order') is distinct from 'array' or jsonb_typeof(p_layout->'hidden') is distinct from 'array'
     or p_layout - 'order' - 'hidden' <> '{}'::jsonb then
    raise exception 'ترتيب الكروت مش مظبوط.' using errcode = 'P0001', hint = 'bad_settings';
  end if;
  insert into admin_prefs (user_id, kpi_layout) values (auth.uid(), p_layout)
  on conflict (user_id) do update set kpi_layout = excluded.kpi_layout, updated_at = now();
end $$;

revoke all on function admin_kpi_layout(), admin_kpi_layout_save(jsonb) from public, anon;
grant execute on function admin_kpi_layout(), admin_kpi_layout_save(jsonb) to authenticated;
