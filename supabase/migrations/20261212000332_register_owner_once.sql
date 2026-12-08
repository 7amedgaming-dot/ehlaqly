-- Ehlaqly 2.0 decision 2: opening a shop never makes two shops from one tap. A second call by the same owner
-- with the same shop name within 10 minutes (a double tap, or a retry after the answer was lost) returns the
-- shop it already made. A branch with another name still opens normally. Copied from
-- 20261212000113_easy_barber_signup.sql (the live version); only the lock and the lookup are new.
create or replace function register_owner(p_name text, p_phone text, p_shop_name text, p_area text,
                                          p_lat double precision, p_lng double precision) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if coalesce(p_phone, '') !~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$' then
    raise exception 'اكتب رقم تواصل صحيح.' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'حدد مكان المحل على الخريطة.' using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_shop_name, ''))) not between 2 and 80 then
    raise exception 'اكتب اسم المحل من ٢ لـ ٨٠ حرف.' using errcode = 'P0001';
  end if;
  if auth.uid() is not null then
    -- one at a time per account, so two taps at once can't both miss the lookup
    perform pg_advisory_xact_lock(hashtext('register_owner:' || auth.uid()::text));
    select id into sid from shops
     where owner_id = auth.uid() and deleted_at is null and trim(name) = trim(p_shop_name)
       and created_at > now() - interval '10 minutes'
     order by created_at desc limit 1;
    if sid is not null then return sid; end if;
  end if;
  -- The shop contact can differ from the number verified for the account.
  sid := register_owner(p_name, '', p_shop_name, left(trim(coalesce(p_area, '')), 200),
                        p_lat, p_lng, '', array[p_name], '{}'::jsonb);
  update shops set contact_phone = p_phone, explicit_services = true where id = sid;
  return sid;
end $$;
