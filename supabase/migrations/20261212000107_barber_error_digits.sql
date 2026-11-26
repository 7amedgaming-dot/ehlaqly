-- Use Arabic-Indic digits in the owner-facing shop and profile validation.

create or replace function shop_edit(p_shop uuid, p_name text default null, p_area text default null, p_hours text default null,
                                     p_offer text default null, p_prices jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare k text; v int;
begin
  perform require_owner(p_shop);
  if p_name is not null and length(trim(p_name)) not between 2 and 80 then raise exception 'اسم المحل من ٢ لـ ٨٠ حرف.' using errcode = 'P0001'; end if;
  update shops set
    name = coalesce(nullif(trim(p_name), ''), name),
    area = coalesce(left(trim(p_area), 120), area),
    hours = coalesce(left(trim(p_hours), 80), hours),
    offer = case when p_offer is null then offer else nullif(left(trim(p_offer), 120), '') end
  where id = p_shop;
  if p_prices is not null then
    for k, v in select key, nullif(value #>> '{}', '')::int from jsonb_each(p_prices) loop
      if not exists (select 1 from service_catalog where key = k) then continue; end if;
      if v is null or v <= 0 then delete from shop_services where shop_id = p_shop and key = k;
      elsif v > 100000 then raise exception 'السعر كبير أوي.' using errcode = 'P0001';
      else insert into shop_services (shop_id, key, price) values (p_shop, k, v) on conflict (shop_id, key) do update set price = v;
      end if;
    end loop;
    if not exists (select 1 from shop_services where shop_id = p_shop) then
      raise exception 'لازم خدمة واحدة على الأقل بسعر.' using errcode = 'P0001';
    end if;
  end if;
end $$;

create or replace function barber_profile_update(p_chair uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c chairs; sk text[]; sv text[]; dof int[]; k text; yrs int; photo text;
begin
  if not can_edit_barber(p_chair) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into c from chairs where id = p_chair;
  if length(coalesce(p->>'bio', '')) > 300 then raise exception 'النبذة طويلة. خليها أقل من ٣٠٠ حرف.' using errcode = 'P0001'; end if;
  select coalesce(array_agg(distinct left(trim(x), 30)) filter (where trim(x) <> ''), '{}') into sk
    from jsonb_array_elements_text(coalesce(p->'skills', '[]'::jsonb)) x;
  if cardinality(sk) > 10 then raise exception 'أقصى عدد ١٠ مهارات.' using errcode = 'P0001'; end if;
  select coalesce(array_agg(distinct x), '{}') into sv from jsonb_array_elements_text(coalesce(p->'services', '[]'::jsonb)) x;
  foreach k in array sv loop
    if not svc_offered(c.shop_id, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
  end loop;
  select coalesce(array_agg(distinct x::int order by x::int), '{}') into dof from jsonb_array_elements_text(coalesce(p->'days_off', '[]'::jsonb)) x;
  if exists (select 1 from unnest(dof) d where d not between 0 and 6) then raise exception 'أيام الإجازة مش مظبوطة.' using errcode = 'P0001'; end if;
  if cardinality(dof) = 7 then raise exception 'مينفعش الأسبوع كله إجازة.' using errcode = 'P0001'; end if;
  yrs := nullif(p->>'experience_years', '')::int;
  if yrs is not null and yrs not between 0 and 60 then raise exception 'سنين الخبرة من ٠ لـ ٦٠.' using errcode = 'P0001'; end if;
  photo := nullif(trim(coalesce(p->>'photo_url', '')), '');
  if photo is not null and (photo !~ '^https://' or length(photo) > 500) then raise exception 'رابط الصورة مش مظبوط.' using errcode = 'P0001'; end if;
  insert into barber_profiles (chair_id, bio, photo_url, skills, experience_years, services, days_off, active, updated_at)
  values (p_chair, trim(coalesce(p->>'bio', '')), photo, sk, yrs, sv, dof, coalesce((p->>'active')::boolean, true), now())
  on conflict (chair_id) do update set bio = excluded.bio, photo_url = excluded.photo_url, skills = excluded.skills,
    experience_years = excluded.experience_years, services = excluded.services, days_off = excluded.days_off,
    active = excluded.active, updated_at = now();
  return barber_profile_get(p_chair);
end $$;
