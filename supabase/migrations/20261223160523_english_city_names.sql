-- L05-03: customers find shops and areas by the English city and governorate name too (Maadi, Giza).
alter table eg_cities add column if not exists name_en text check (length(name_en) between 2 and 40);
update eg_cities c set name_en = v.en from (values
  ('cairo', 'مدينة نصر', 'Nasr City'),
  ('cairo', 'مصر الجديدة', 'Heliopolis'),
  ('cairo', 'المعادي', 'Maadi'),
  ('cairo', 'وسط البلد', 'Downtown'),
  ('cairo', 'التجمع الخامس', 'New Cairo (5th Settlement)'),
  ('cairo', 'الشروق', 'El Shorouk'),
  ('cairo', 'مدينتي', 'Madinaty'),
  ('cairo', 'بدر', 'Badr City'),
  ('cairo', 'شبرا', 'Shubra'),
  ('cairo', 'المقطم', 'Mokattam'),
  ('cairo', 'حلوان', 'Helwan'),
  ('cairo', 'المطرية', 'El Matareya'),
  ('cairo', 'عين شمس', 'Ain Shams'),
  ('cairo', 'الزمالك', 'Zamalek'),
  ('cairo', 'السيدة زينب', 'Sayeda Zeinab'),
  ('cairo', 'المرج', 'El Marg'),
  ('cairo', '15 مايو', '15th of May'),
  ('cairo', 'العباسية', 'Abbassia'),
  ('giza', 'الدقي', 'Dokki'),
  ('giza', 'المهندسين', 'Mohandessin'),
  ('giza', 'الهرم', 'Haram'),
  ('giza', 'فيصل', 'Faisal'),
  ('giza', 'إمبابة', 'Imbaba'),
  ('giza', '6 أكتوبر', '6th of October'),
  ('giza', 'الشيخ زايد', 'Sheikh Zayed'),
  ('giza', 'العجوزة', 'Agouza'),
  ('giza', 'بولاق الدكرور', 'Boulaq El Dakrour'),
  ('giza', 'الحوامدية', 'El Hawamdeya'),
  ('giza', 'البدرشين', 'El Badrasheen'),
  ('giza', 'العياط', 'El Ayat'),
  ('giza', 'الصف', 'El Saff'),
  ('giza', 'أوسيم', 'Ausim'),
  ('giza', 'كرداسة', 'Kerdasa'),
  ('giza', 'أطفيح', 'Atfih'),
  ('giza', 'الواحات البحرية', 'Bahariya Oasis'),
  ('alex', 'محطة الرمل', 'Raml Station'),
  ('alex', 'سموحة', 'Smouha'),
  ('alex', 'ميامي', 'Miami'),
  ('alex', 'سيدي بشر', 'Sidi Bishr'),
  ('alex', 'العجمي', 'Agami'),
  ('alex', 'المنتزه', 'Montaza'),
  ('alex', 'العامرية', 'Amreya'),
  ('alex', 'برج العرب', 'Borg El Arab'),
  ('alex', 'كرموز', 'Karmouz'),
  ('alex', 'الجمرك', 'El Gomrok'),
  ('alex', 'سيدي جابر', 'Sidi Gaber'),
  ('alex', 'أبو قير', 'Abu Qir'),
  ('qalyubia', 'بنها', 'Banha'),
  ('qalyubia', 'شبرا الخيمة', 'Shubra El Kheima'),
  ('qalyubia', 'قليوب', 'Qalyub'),
  ('qalyubia', 'الخانكة', 'El Khanka'),
  ('qalyubia', 'العبور', 'El Obour'),
  ('qalyubia', 'القناطر الخيرية', 'El Qanater El Khayreya'),
  ('qalyubia', 'طوخ', 'Tukh'),
  ('qalyubia', 'كفر شكر', 'Kafr Shukr'),
  ('qalyubia', 'شبين القناطر', 'Shibin El Qanater'),
  ('qalyubia', 'الخصوص', 'El Khosous'),
  ('sharqia', 'الزقازيق', 'Zagazig'),
  ('sharqia', 'العاشر من رمضان', '10th of Ramadan'),
  ('sharqia', 'بلبيس', 'Bilbeis'),
  ('sharqia', 'منيا القمح', 'Minya El Qamh'),
  ('sharqia', 'أبو حماد', 'Abu Hammad'),
  ('sharqia', 'فاقوس', 'Faqous'),
  ('sharqia', 'الحسينية', 'El Husseiniya'),
  ('sharqia', 'أبو كبير', 'Abu Kebir'),
  ('sharqia', 'ههيا', 'Hihya'),
  ('sharqia', 'ديرب نجم', 'Diarb Negm'),
  ('sharqia', 'كفر صقر', 'Kafr Saqr'),
  ('sharqia', 'الصالحية الجديدة', 'New Salhia'),
  ('sharqia', 'مشتول السوق', 'Mashtoul El Souq'),
  ('sharqia', 'الإبراهيمية', 'El Ibrahimiya'),
  ('sharqia', 'أولاد صقر', 'Awlad Saqr'),
  ('dakahlia', 'المنصورة', 'Mansoura'),
  ('dakahlia', 'طلخا', 'Talkha'),
  ('dakahlia', 'ميت غمر', 'Mit Ghamr'),
  ('dakahlia', 'السنبلاوين', 'El Senbellawein'),
  ('dakahlia', 'أجا', 'Aga'),
  ('dakahlia', 'دكرنس', 'Dekernes'),
  ('dakahlia', 'بلقاس', 'Belqas'),
  ('dakahlia', 'شربين', 'Sherbin'),
  ('dakahlia', 'المنزلة', 'El Manzala'),
  ('dakahlia', 'منية النصر', 'Minyat El Nasr'),
  ('dakahlia', 'تمي الأمديد', 'Temay El Amdeed'),
  ('dakahlia', 'المطرية', 'El Matareya'),
  ('dakahlia', 'جمصة', 'Gamasa'),
  ('dakahlia', 'نبروه', 'Nabaroh'),
  ('gharbia', 'طنطا', 'Tanta'),
  ('gharbia', 'المحلة الكبرى', 'El Mahalla El Kubra'),
  ('gharbia', 'كفر الزيات', 'Kafr El Zayat'),
  ('gharbia', 'زفتى', 'Zefta'),
  ('gharbia', 'السنطة', 'El Santa'),
  ('gharbia', 'بسيون', 'Basyoun'),
  ('gharbia', 'قطور', 'Qutour'),
  ('gharbia', 'سمنود', 'Samannoud'),
  ('monufia', 'شبين الكوم', 'Shebin El Kom'),
  ('monufia', 'منوف', 'Menouf'),
  ('monufia', 'أشمون', 'Ashmoun'),
  ('monufia', 'مدينة السادات', 'Sadat City'),
  ('monufia', 'قويسنا', 'Quesna'),
  ('monufia', 'الباجور', 'El Bagour'),
  ('monufia', 'بركة السبع', 'Berket El Sabaa'),
  ('monufia', 'تلا', 'Tala'),
  ('monufia', 'الشهداء', 'El Shohada'),
  ('monufia', 'سرس الليان', 'Sers El Lyan'),
  ('beheira', 'دمنهور', 'Damanhour'),
  ('beheira', 'كفر الدوار', 'Kafr El Dawwar'),
  ('beheira', 'رشيد', 'Rashid (Rosetta)'),
  ('beheira', 'إدكو', 'Edku'),
  ('beheira', 'أبو المطامير', 'Abu El Matamir'),
  ('beheira', 'حوش عيسى', 'Hosh Issa'),
  ('beheira', 'الدلنجات', 'El Delengat'),
  ('beheira', 'كوم حمادة', 'Kom Hamada'),
  ('beheira', 'إيتاي البارود', 'Itay El Baroud'),
  ('beheira', 'شبراخيت', 'Shubrakhit'),
  ('beheira', 'المحمودية', 'El Mahmoudiya'),
  ('beheira', 'وادي النطرون', 'Wadi El Natrun'),
  ('beheira', 'النوبارية', 'Nubariya'),
  ('kafrelsheikh', 'كفر الشيخ', 'Kafr El Sheikh'),
  ('kafrelsheikh', 'دسوق', 'Desouk'),
  ('kafrelsheikh', 'فوه', 'Fuwwah'),
  ('kafrelsheikh', 'مطوبس', 'Metoubes'),
  ('kafrelsheikh', 'بيلا', 'Biyala'),
  ('kafrelsheikh', 'الحامول', 'El Hamoul'),
  ('kafrelsheikh', 'سيدي سالم', 'Sidi Salem'),
  ('kafrelsheikh', 'الرياض', 'El Riyad'),
  ('kafrelsheikh', 'قلين', 'Qallin'),
  ('kafrelsheikh', 'بلطيم', 'Baltim'),
  ('kafrelsheikh', 'برج البرلس', 'Borg El Burullus'),
  ('damietta', 'دمياط', 'Damietta'),
  ('damietta', 'دمياط الجديدة', 'New Damietta'),
  ('damietta', 'رأس البر', 'Ras El Bar'),
  ('damietta', 'فارسكور', 'Faraskur'),
  ('damietta', 'كفر سعد', 'Kafr Saad'),
  ('damietta', 'الزرقا', 'El Zarqa'),
  ('damietta', 'كفر البطيخ', 'Kafr El Battikh'),
  ('portsaid', 'بورسعيد', 'Port Said'),
  ('portsaid', 'بورفؤاد', 'Port Fouad'),
  ('ismailia', 'الإسماعيلية', 'Ismailia'),
  ('ismailia', 'فايد', 'Fayed'),
  ('ismailia', 'القنطرة غرب', 'El Qantara West'),
  ('ismailia', 'القنطرة شرق', 'El Qantara East'),
  ('ismailia', 'التل الكبير', 'El Tal El Kebir'),
  ('ismailia', 'أبو صوير', 'Abu Suwir'),
  ('ismailia', 'القصاصين', 'El Qassasin'),
  ('suez', 'السويس', 'Suez'),
  ('suez', 'الأربعين', 'El Arbaeen'),
  ('suez', 'عتاقة', 'Ataqah'),
  ('suez', 'الجناين', 'El Ganayen'),
  ('suez', 'فيصل', 'Faisal'),
  ('suez', 'العين السخنة', 'Ain Sokhna'),
  ('fayoum', 'الفيوم', 'Fayoum'),
  ('fayoum', 'سنورس', 'Sinnuris'),
  ('fayoum', 'إطسا', 'Itsa'),
  ('fayoum', 'طامية', 'Tamiya'),
  ('fayoum', 'أبشواي', 'Ibshaway'),
  ('fayoum', 'يوسف الصديق', 'Youssef El Seddik'),
  ('benisuef', 'بني سويف', 'Beni Suef'),
  ('benisuef', 'الواسطى', 'El Wasta'),
  ('benisuef', 'ناصر', 'Nasser'),
  ('benisuef', 'إهناسيا', 'Ihnasya'),
  ('benisuef', 'ببا', 'Biba'),
  ('benisuef', 'الفشن', 'El Fashn'),
  ('benisuef', 'سمسطا', 'Sumusta'),
  ('benisuef', 'بني سويف الجديدة', 'New Beni Suef'),
  ('minya', 'المنيا', 'Minya'),
  ('minya', 'ملوي', 'Mallawi'),
  ('minya', 'سمالوط', 'Samalut'),
  ('minya', 'مغاغة', 'Maghagha'),
  ('minya', 'بني مزار', 'Beni Mazar'),
  ('minya', 'مطاي', 'Matay'),
  ('minya', 'أبو قرقاص', 'Abu Qurqas'),
  ('minya', 'دير مواس', 'Deir Mawas'),
  ('minya', 'العدوة', 'El Edwa'),
  ('minya', 'المنيا الجديدة', 'New Minya'),
  ('assiut', 'أسيوط', 'Assiut'),
  ('assiut', 'ديروط', 'Dairut'),
  ('assiut', 'القوصية', 'El Qusiya'),
  ('assiut', 'منفلوط', 'Manfalut'),
  ('assiut', 'أبنوب', 'Abnoub'),
  ('assiut', 'أبو تيج', 'Abu Tig'),
  ('assiut', 'الغنايم', 'El Ghanayem'),
  ('assiut', 'البداري', 'El Badari'),
  ('assiut', 'صدفا', 'Sidfa'),
  ('assiut', 'أسيوط الجديدة', 'New Assiut'),
  ('sohag', 'سوهاج', 'Sohag'),
  ('sohag', 'أخميم', 'Akhmim'),
  ('sohag', 'جرجا', 'Girga'),
  ('sohag', 'طهطا', 'Tahta'),
  ('sohag', 'طما', 'Tima'),
  ('sohag', 'المراغة', 'El Maragha'),
  ('sohag', 'البلينا', 'El Balyana'),
  ('sohag', 'المنشأة', 'El Monshaa'),
  ('sohag', 'دار السلام', 'Dar El Salam'),
  ('sohag', 'جهينة', 'Juhayna'),
  ('qena', 'قنا', 'Qena'),
  ('qena', 'نجع حمادي', 'Nag Hammadi'),
  ('qena', 'دشنا', 'Dishna'),
  ('qena', 'قوص', 'Qus'),
  ('qena', 'نقادة', 'Naqada'),
  ('qena', 'أبو تشت', 'Abu Tesht'),
  ('qena', 'فرشوط', 'Farshut'),
  ('qena', 'قفط', 'Qift'),
  ('qena', 'الوقف', 'El Waqf'),
  ('luxor', 'الأقصر', 'Luxor'),
  ('luxor', 'إسنا', 'Esna'),
  ('luxor', 'أرمنت', 'Armant'),
  ('luxor', 'القرنة', 'El Qurna'),
  ('luxor', 'البياضية', 'El Bayadiya'),
  ('aswan', 'أسوان', 'Aswan'),
  ('aswan', 'كوم أمبو', 'Kom Ombo'),
  ('aswan', 'إدفو', 'Edfu'),
  ('aswan', 'دراو', 'Daraw'),
  ('aswan', 'نصر النوبة', 'Nasr El Nuba'),
  ('aswan', 'أبو سمبل', 'Abu Simbel'),
  ('redsea', 'الغردقة', 'Hurghada'),
  ('redsea', 'سفاجا', 'Safaga'),
  ('redsea', 'القصير', 'El Quseir'),
  ('redsea', 'مرسى علم', 'Marsa Alam'),
  ('redsea', 'رأس غارب', 'Ras Gharib'),
  ('redsea', 'الجونة', 'El Gouna'),
  ('redsea', 'شلاتين', 'Shalateen'),
  ('newvalley', 'الخارجة', 'Kharga'),
  ('newvalley', 'الداخلة', 'Dakhla'),
  ('newvalley', 'الفرافرة', 'Farafra'),
  ('newvalley', 'باريس', 'Baris'),
  ('matrouh', 'مرسى مطروح', 'Marsa Matrouh'),
  ('matrouh', 'العلمين', 'El Alamein'),
  ('matrouh', 'الحمام', 'El Hammam'),
  ('matrouh', 'الضبعة', 'El Dabaa'),
  ('matrouh', 'سيدي براني', 'Sidi Barrani'),
  ('matrouh', 'السلوم', 'El Salloum'),
  ('matrouh', 'سيوة', 'Siwa'),
  ('northsinai', 'العريش', 'El Arish'),
  ('northsinai', 'الشيخ زويد', 'Sheikh Zuweid'),
  ('northsinai', 'رفح', 'Rafah'),
  ('northsinai', 'بئر العبد', 'Bir El Abd'),
  ('northsinai', 'الحسنة', 'El Hasana'),
  ('northsinai', 'نخل', 'Nakhl'),
  ('southsinai', 'الطور', 'El Tor'),
  ('southsinai', 'شرم الشيخ', 'Sharm El Sheikh'),
  ('southsinai', 'دهب', 'Dahab'),
  ('southsinai', 'نويبع', 'Nuweiba'),
  ('southsinai', 'طابا', 'Taba'),
  ('southsinai', 'سانت كاترين', 'Saint Catherine'),
  ('southsinai', 'رأس سدر', 'Ras Sedr'),
  ('southsinai', 'أبو زنيمة', 'Abu Zenima'),
  ('southsinai', 'أبو رديس', 'Abu Rudeis')
) as v(gov, ar, en) where c.governorate = v.gov and c.name = v.ar;

-- live version: 20261212000358_location_system_v2.sql, plus name_en
create or replace function areas_live() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'name_en', c.name_en, 'city', c.id, 'governorate', g.code, 'gov_name', g.name,
                                               'lat', x.lat, 'lng', x.lng, 'shops', x.shops)
                            order by g.sort, x.shops desc, c.sort), '[]'::jsonb)
  from (
    select a.city, avg(a.lat) as lat, avg(a.lng) as lng, count(*)::int as shops
    from (
      select coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city, s.lat, s.lng
      from shops s
      where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
        and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
        and not s.everywhere and s.lat is not null and s.lng is not null
    ) a
    where a.city is not null
    group by a.city
  ) x
  join eg_cities c on c.id = x.city
  join eg_governorates g on g.code = c.governorate
$$;

-- live version: 20261222142622_search_stats_speed.sql, plus both English names in the searched text
CREATE OR REPLACE FUNCTION public.shops_search(p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_radius_km double precision DEFAULT 5, p_q text DEFAULT NULL::text, p_governorate text DEFAULT NULL::text, p_city integer DEFAULT NULL::integer, p_service text DEFAULT NULL::text, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare located boolean := p_lat is not null and p_lng is not null; r double precision; dlat double precision; dlng double precision;
        q text := nullif(trim(ar_norm(p_q)), ''); lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
        off int := least(greatest(coalesce(p_offset, 0), 0), 2000); total int; rows_ jsonb;
        -- a shop code (A3.4): 3–9 digits, Arabic or English, finds that one shop wherever it is
        q_code int := case when digits_norm(btrim(coalesce(p_q, ''))) ~ '^[0-9]{3,9}$' then digits_norm(btrim(p_q))::int end;
begin
  if located and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then
    raise exception 'المكان مش مظبوط.' using errcode = 'P0001';
  end if;
  if located then
    select x into r from unnest(array[1, 3, 5, 10, 20]::float8[]) x order by abs(x - coalesce(p_radius_km, 5)), x limit 1;
    dlat := r / 111.0; dlng := r / (111.0 * greatest(cos(radians(p_lat)), 0.01));
  end if;
  with base as (
    -- two branches so the located one can use shops_geo (an «everywhere or bbox» filter scans every shop)
    select s.id, s.everywhere, s.rating_avg, s.rating_count, s.name, s.featured_until, s.featured_from, s.featured_order, s.shop_code,
      case when located and not s.everywhere then 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) end as km,
      coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city
    from shops s
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and (not located or s.everywhere or s.shop_code = q_code)
      and (p_service is null or svc_offered(s.id, p_service))
    union all
    select s.id, s.everywhere, s.rating_avg, s.rating_count, s.name, s.featured_until, s.featured_from, s.featured_order, s.shop_code,
      case when located and not s.everywhere then 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) end as km,
      coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city
    from shops s
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and located and not s.everywhere and s.shop_code is distinct from q_code and s.lat between p_lat - dlat and p_lat + dlat and s.lng between p_lng - dlng and p_lng + dlng
      and (p_service is null or svc_offered(s.id, p_service))
  ), hit as (
    select b.*, c.governorate as gov, c.name as city_name, g.name as gov_name
    from base b left join eg_cities c on c.id = b.city left join eg_governorates g on g.code = c.governorate
    where (b.shop_code = q_code or ((not located or b.everywhere or b.km <= r)
      and (p_governorate is null or c.governorate = p_governorate)
      and (p_city is null or b.city = p_city)))
      and (q is null or b.shop_code = q_code or position(q in ar_norm(concat_ws(' ', b.name, (select area from shops where id = b.id), g.name, c.name, g.name_en, c.name_en,
            (select string_agg(coalesce(ss.display_name, sc.name), ' ') from service_catalog sc
               left join shop_services ss on ss.shop_id = b.id and ss.key = sc.key where svc_offered(b.id, sc.key))))) > 0)
  ), ranked as (
    select h.*, row_number() over (order by h.everywhere desc, case when located then h.km end,
                                    (h.featured_until > now() and (h.featured_from is null or h.featured_from <= now())) desc nulls last,
                                    h.rating_avg desc nulls last, h.name, h.id) as rn
    from hit h
  )
  -- the card is the expensive part: build it only for the page that is sent
  select (select count(*)::int from ranked), coalesce((
    select jsonb_agg((select to_jsonb(n) - 'distance_km' from nearby_shops_card(h.id) n)
        || jsonb_build_object('shop_code', h.shop_code, 'distance_km', case when located and not h.everywhere then round(h.km::numeric, 2) end,
                              'governorate', h.gov, 'gov_name', h.gov_name, 'city', h.city, 'city_name', h.city_name,
                              'featured_order', case when h.featured_until > now() then h.featured_order end) order by h.rn)
    from ranked h where h.rn > off and h.rn <= off + lim), '[]')
  into total, rows_;
  return jsonb_build_object('located', located, 'radius', r, 'total', total, 'offset', off, 'shops', rows_);
end $function$;
