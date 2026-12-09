-- #304 part 1 (owner's decision 2026-12-09): a shop's place = governorate + city from a list, the detailed
-- address as free text (shops.area), and a pin the barber puts on the shop (GPS «أنا في المحل دلوقتي» or by
-- hand). The pin is checked before it is saved: never the map's start point (downtown Cairo), inside Egypt,
-- and inside the chosen governorate; a pin outside it is saved only when the barber confirms, marked for review.

create table if not exists eg_governorates (
  code text primary key check (code ~ '^[a-z]{3,20}$'),
  name text not null unique, name_en text not null,
  lat double precision not null, lng double precision not null,           -- where the map opens
  min_lat double precision not null, max_lat double precision not null,   -- generous bounds for the check
  min_lng double precision not null, max_lng double precision not null,
  sort int not null default 0
);
create table if not exists eg_cities (
  id int generated always as identity primary key,
  governorate text not null references eg_governorates (code),
  name text not null check (length(name) between 2 and 40),
  lat double precision not null, lng double precision not null,           -- where the map opens
  sort int not null default 0,
  unique (governorate, name)
);
alter table eg_governorates enable row level security;
alter table eg_cities enable row level security;
drop policy if exists eg_governorates_read on eg_governorates;
create policy eg_governorates_read on eg_governorates for select using (true);
drop policy if exists eg_cities_read on eg_cities;
create policy eg_cities_read on eg_cities for select using (true);
revoke all on eg_governorates, eg_cities from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on eg_governorates, eg_cities from anon, authenticated;
    grant select on eg_governorates, eg_cities to anon, authenticated;
  end if;
end $$;

insert into eg_governorates (code, name, name_en, lat, lng, min_lat, max_lat, min_lng, max_lng, sort) values
  ('cairo', 'القاهرة', 'Cairo', 30.0444, 31.2357, 29.7, 30.3, 31.1, 31.95, 1),
  ('giza', 'الجيزة', 'Giza', 30.0131, 31.2089, 28.0, 30.35, 28.5, 31.45, 2),
  ('alex', 'الإسكندرية', 'Alexandria', 31.2001, 29.9187, 30.8, 31.4, 29.3, 30.15, 3),
  ('qalyubia', 'القليوبية', 'Qalyubia', 30.466, 31.1858, 30.1, 30.6, 31.0, 31.55, 4),
  ('sharqia', 'الشرقية', 'Sharqia', 30.5877, 31.502, 30.2, 31.1, 31.25, 32.25, 5),
  ('dakahlia', 'الدقهلية', 'Dakahlia', 31.0409, 31.3785, 30.6, 31.6, 31.0, 32.1, 6),
  ('gharbia', 'الغربية', 'Gharbia', 30.7865, 31.0004, 30.5, 31.15, 30.75, 31.35, 7),
  ('monufia', 'المنوفية', 'Monufia', 30.5503, 31.0106, 30.2, 30.75, 30.5, 31.3, 8),
  ('beheira', 'البحيرة', 'Beheira', 31.0341, 30.4682, 30.2, 31.5, 29.6, 30.95, 9),
  ('kafrelsheikh', 'كفر الشيخ', 'Kafr El Sheikh', 31.1107, 30.9388, 30.9, 31.65, 30.3, 31.4, 10),
  ('damietta', 'دمياط', 'Damietta', 31.4165, 31.8133, 31.1, 31.6, 31.5, 32.15, 11),
  ('portsaid', 'بورسعيد', 'Port Said', 31.2653, 32.3019, 30.9, 31.35, 32.0, 32.6, 12),
  ('ismailia', 'الإسماعيلية', 'Ismailia', 30.5965, 32.2715, 30.25, 30.95, 31.75, 32.6, 13),
  ('suez', 'السويس', 'Suez', 29.9668, 32.5498, 29.4, 30.3, 32.1, 32.75, 14),
  ('fayoum', 'الفيوم', 'Fayoum', 29.3084, 30.8428, 28.9, 29.7, 29.9, 31.15, 15),
  ('benisuef', 'بني سويف', 'Beni Suef', 29.0661, 31.0994, 28.6, 29.4, 30.5, 31.6, 16),
  ('minya', 'المنيا', 'Minya', 28.1099, 30.7503, 27.6, 28.75, 30.3, 31.25, 17),
  ('assiut', 'أسيوط', 'Assiut', 27.1809, 31.1837, 26.8, 27.75, 30.6, 31.65, 18),
  ('sohag', 'سوهاج', 'Sohag', 26.5591, 31.6957, 26.1, 27.0, 31.2, 32.1, 19),
  ('qena', 'قنا', 'Qena', 26.1551, 32.716, 25.75, 26.5, 32.0, 33.1, 20),
  ('luxor', 'الأقصر', 'Luxor', 25.6872, 32.6396, 25.2, 25.95, 32.3, 32.95, 21),
  ('aswan', 'أسوان', 'Aswan', 24.0889, 32.8998, 22.0, 25.1, 31.5, 33.5, 22),
  ('redsea', 'البحر الأحمر', 'Red Sea', 27.2579, 33.8116, 22.0, 29.0, 32.6, 36.9, 23),
  ('newvalley', 'الوادي الجديد', 'New Valley', 25.439, 30.5586, 22.0, 27.5, 24.7, 31.5, 24),
  ('matrouh', 'مطروح', 'Matrouh', 31.3543, 27.2373, 29.0, 31.7, 24.7, 29.6, 25),
  ('northsinai', 'شمال سيناء', 'North Sinai', 31.1316, 33.7984, 29.8, 31.35, 32.55, 34.95, 26),
  ('southsinai', 'جنوب سيناء', 'South Sinai', 28.2364, 33.6254, 27.7, 30.0, 32.6, 35.0, 27)
on conflict (code) do nothing;

insert into eg_cities (governorate, name, lat, lng, sort) values
  ('cairo', 'مدينة نصر', 30.0566, 31.3301, 1),
  ('cairo', 'مصر الجديدة', 30.089, 31.322, 2),
  ('cairo', 'المعادي', 29.9602, 31.2569, 3),
  ('cairo', 'وسط البلد', 30.0478, 31.24, 4),
  ('cairo', 'التجمع الخامس', 30.0074, 31.4913, 5),
  ('cairo', 'الشروق', 30.121, 31.606, 6),
  ('cairo', 'مدينتي', 30.096, 31.656, 7),
  ('cairo', 'بدر', 30.136, 31.717, 8),
  ('cairo', 'شبرا', 30.082, 31.245, 9),
  ('cairo', 'المقطم', 30.013, 31.302, 10),
  ('cairo', 'حلوان', 29.85, 31.334, 11),
  ('cairo', 'المطرية', 30.121, 31.313, 12),
  ('cairo', 'عين شمس', 30.131, 31.329, 13),
  ('cairo', 'الزمالك', 30.061, 31.219, 14),
  ('cairo', 'السيدة زينب', 30.03, 31.235, 15),
  ('cairo', 'المرج', 30.152, 31.336, 16),
  ('cairo', '15 مايو', 29.85, 31.38, 17),
  ('cairo', 'العباسية', 30.072, 31.283, 18),
  ('giza', 'الدقي', 30.038, 31.211, 1),
  ('giza', 'المهندسين', 30.056, 31.2, 2),
  ('giza', 'الهرم', 29.99, 31.15, 3),
  ('giza', 'فيصل', 30.0, 31.17, 4),
  ('giza', 'إمبابة', 30.075, 31.207, 5),
  ('giza', '6 أكتوبر', 29.96, 30.93, 6),
  ('giza', 'الشيخ زايد', 30.04, 30.98, 7),
  ('giza', 'العجوزة', 30.052, 31.21, 8),
  ('giza', 'بولاق الدكرور', 30.039, 31.188, 9),
  ('giza', 'الحوامدية', 29.9, 31.25, 10),
  ('giza', 'البدرشين', 29.85, 31.27, 11),
  ('giza', 'العياط', 29.62, 31.26, 12),
  ('giza', 'الصف', 29.57, 31.28, 13),
  ('giza', 'أوسيم', 30.125, 31.135, 14),
  ('giza', 'كرداسة', 30.03, 31.11, 15),
  ('giza', 'أطفيح', 29.415, 31.25, 16),
  ('giza', 'الواحات البحرية', 28.35, 28.86, 17),
  ('alex', 'محطة الرمل', 31.2, 29.9, 1),
  ('alex', 'سموحة', 31.215, 29.945, 2),
  ('alex', 'ميامي', 31.268, 30.003, 3),
  ('alex', 'سيدي بشر', 31.26, 29.99, 4),
  ('alex', 'العجمي', 31.095, 29.76, 5),
  ('alex', 'المنتزه', 31.283, 30.015, 6),
  ('alex', 'العامرية', 31.03, 29.8, 7),
  ('alex', 'برج العرب', 30.92, 29.54, 8),
  ('alex', 'كرموز', 31.19, 29.89, 9),
  ('alex', 'الجمرك', 31.205, 29.88, 10),
  ('alex', 'سيدي جابر', 31.22, 29.94, 11),
  ('alex', 'أبو قير', 31.315, 30.065, 12),
  ('qalyubia', 'بنها', 30.466, 31.1858, 1),
  ('qalyubia', 'شبرا الخيمة', 30.1286, 31.2422, 2),
  ('qalyubia', 'قليوب', 30.18, 31.205, 3),
  ('qalyubia', 'الخانكة', 30.21, 31.37, 4),
  ('qalyubia', 'العبور', 30.228, 31.479, 5),
  ('qalyubia', 'القناطر الخيرية', 30.193, 31.136, 6),
  ('qalyubia', 'طوخ', 30.354, 31.201, 7),
  ('qalyubia', 'كفر شكر', 30.551, 31.26, 8),
  ('qalyubia', 'شبين القناطر', 30.313, 31.32, 9),
  ('qalyubia', 'الخصوص', 30.165, 31.315, 10),
  ('sharqia', 'الزقازيق', 30.5877, 31.502, 1),
  ('sharqia', 'العاشر من رمضان', 30.306, 31.742, 2),
  ('sharqia', 'بلبيس', 30.42, 31.56, 3),
  ('sharqia', 'منيا القمح', 30.512, 31.348, 4),
  ('sharqia', 'أبو حماد', 30.53, 31.67, 5),
  ('sharqia', 'فاقوس', 30.728, 31.797, 6),
  ('sharqia', 'الحسينية', 30.86, 31.92, 7),
  ('sharqia', 'أبو كبير', 30.725, 31.67, 8),
  ('sharqia', 'ههيا', 30.67, 31.59, 9),
  ('sharqia', 'ديرب نجم', 30.75, 31.46, 10),
  ('sharqia', 'كفر صقر', 30.79, 31.63, 11),
  ('sharqia', 'الصالحية الجديدة', 30.64, 31.96, 12),
  ('sharqia', 'مشتول السوق', 30.36, 31.37, 13),
  ('sharqia', 'الإبراهيمية', 30.72, 31.56, 14),
  ('sharqia', 'أولاد صقر', 30.95, 31.7, 15),
  ('dakahlia', 'المنصورة', 31.0409, 31.3785, 1),
  ('dakahlia', 'طلخا', 31.053, 31.377, 2),
  ('dakahlia', 'ميت غمر', 30.716, 31.259, 3),
  ('dakahlia', 'السنبلاوين', 30.886, 31.457, 4),
  ('dakahlia', 'أجا', 30.942, 31.293, 5),
  ('dakahlia', 'دكرنس', 31.088, 31.595, 6),
  ('dakahlia', 'بلقاس', 31.216, 31.356, 7),
  ('dakahlia', 'شربين', 31.191, 31.526, 8),
  ('dakahlia', 'المنزلة', 31.158, 31.937, 9),
  ('dakahlia', 'منية النصر', 31.135, 31.63, 10),
  ('dakahlia', 'تمي الأمديد', 30.935, 31.535, 11),
  ('dakahlia', 'المطرية', 31.18, 32.03, 12),
  ('dakahlia', 'جمصة', 31.443, 31.53, 13),
  ('dakahlia', 'نبروه', 31.095, 31.3, 14),
  ('gharbia', 'طنطا', 30.7865, 31.0004, 1),
  ('gharbia', 'المحلة الكبرى', 30.9697, 31.1663, 2),
  ('gharbia', 'كفر الزيات', 30.824, 30.815, 3),
  ('gharbia', 'زفتى', 30.714, 31.244, 4),
  ('gharbia', 'السنطة', 30.747, 31.13, 5),
  ('gharbia', 'بسيون', 30.943, 30.818, 6),
  ('gharbia', 'قطور', 30.97, 30.955, 7),
  ('gharbia', 'سمنود', 30.962, 31.241, 8),
  ('monufia', 'شبين الكوم', 30.5503, 31.0106, 1),
  ('monufia', 'منوف', 30.465, 30.933, 2),
  ('monufia', 'أشمون', 30.298, 30.976, 3),
  ('monufia', 'مدينة السادات', 30.37, 30.53, 4),
  ('monufia', 'قويسنا', 30.564, 31.15, 5),
  ('monufia', 'الباجور', 30.43, 31.035, 6),
  ('monufia', 'بركة السبع', 30.63, 31.08, 7),
  ('monufia', 'تلا', 30.68, 30.94, 8),
  ('monufia', 'الشهداء', 30.598, 30.898, 9),
  ('monufia', 'سرس الليان', 30.44, 30.97, 10),
  ('beheira', 'دمنهور', 31.0341, 30.4682, 1),
  ('beheira', 'كفر الدوار', 31.134, 30.13, 2),
  ('beheira', 'رشيد', 31.404, 30.417, 3),
  ('beheira', 'إدكو', 31.307, 30.297, 4),
  ('beheira', 'أبو المطامير', 30.91, 30.175, 5),
  ('beheira', 'حوش عيسى', 30.91, 30.29, 6),
  ('beheira', 'الدلنجات', 30.83, 30.53, 7),
  ('beheira', 'كوم حمادة', 30.76, 30.7, 8),
  ('beheira', 'إيتاي البارود', 30.885, 30.665, 9),
  ('beheira', 'شبراخيت', 31.025, 30.71, 10),
  ('beheira', 'المحمودية', 31.18, 30.53, 11),
  ('beheira', 'وادي النطرون', 30.42, 30.35, 12),
  ('beheira', 'النوبارية', 30.66, 30.07, 13),
  ('kafrelsheikh', 'كفر الشيخ', 31.1107, 30.9388, 1),
  ('kafrelsheikh', 'دسوق', 31.131, 30.646, 2),
  ('kafrelsheikh', 'فوه', 31.202, 30.549, 3),
  ('kafrelsheikh', 'مطوبس', 31.293, 30.525, 4),
  ('kafrelsheikh', 'بيلا', 31.174, 31.219, 5),
  ('kafrelsheikh', 'الحامول', 31.312, 31.153, 6),
  ('kafrelsheikh', 'سيدي سالم', 31.27, 30.787, 7),
  ('kafrelsheikh', 'الرياض', 31.24, 30.95, 8),
  ('kafrelsheikh', 'قلين', 31.048, 30.841, 9),
  ('kafrelsheikh', 'بلطيم', 31.555, 31.089, 10),
  ('kafrelsheikh', 'برج البرلس', 31.58, 30.99, 11),
  ('damietta', 'دمياط', 31.4165, 31.8133, 1),
  ('damietta', 'دمياط الجديدة', 31.438, 31.683, 2),
  ('damietta', 'رأس البر', 31.514, 31.816, 3),
  ('damietta', 'فارسكور', 31.329, 31.715, 4),
  ('damietta', 'كفر سعد', 31.356, 31.687, 5),
  ('damietta', 'الزرقا', 31.205, 31.63, 6),
  ('damietta', 'كفر البطيخ', 31.39, 31.73, 7),
  ('portsaid', 'بورسعيد', 31.2653, 32.3019, 1),
  ('portsaid', 'بورفؤاد', 31.25, 32.32, 2),
  ('ismailia', 'الإسماعيلية', 30.5965, 32.2715, 1),
  ('ismailia', 'فايد', 30.324, 32.298, 2),
  ('ismailia', 'القنطرة غرب', 30.85, 32.32, 3),
  ('ismailia', 'القنطرة شرق', 30.853, 32.33, 4),
  ('ismailia', 'التل الكبير', 30.555, 31.81, 5),
  ('ismailia', 'أبو صوير', 30.565, 32.1, 6),
  ('ismailia', 'القصاصين', 30.565, 31.93, 7),
  ('suez', 'السويس', 29.9668, 32.5498, 1),
  ('suez', 'الأربعين', 29.98, 32.54, 2),
  ('suez', 'عتاقة', 29.96, 32.48, 3),
  ('suez', 'الجناين', 29.93, 32.51, 4),
  ('suez', 'فيصل', 29.975, 32.53, 5),
  ('suez', 'العين السخنة', 29.6, 32.33, 6),
  ('fayoum', 'الفيوم', 29.3084, 30.8428, 1),
  ('fayoum', 'سنورس', 29.408, 30.866, 2),
  ('fayoum', 'إطسا', 29.24, 30.79, 3),
  ('fayoum', 'طامية', 29.476, 30.96, 4),
  ('fayoum', 'أبشواي', 29.36, 30.68, 5),
  ('fayoum', 'يوسف الصديق', 29.4, 30.65, 6),
  ('benisuef', 'بني سويف', 29.0661, 31.0994, 1),
  ('benisuef', 'الواسطى', 29.338, 31.205, 2),
  ('benisuef', 'ناصر', 29.15, 31.13, 3),
  ('benisuef', 'إهناسيا', 29.085, 30.933, 4),
  ('benisuef', 'ببا', 28.922, 30.985, 5),
  ('benisuef', 'الفشن', 28.824, 30.899, 6),
  ('benisuef', 'سمسطا', 28.927, 30.854, 7),
  ('benisuef', 'بني سويف الجديدة', 29.08, 31.16, 8),
  ('minya', 'المنيا', 28.1099, 30.7503, 1),
  ('minya', 'ملوي', 27.731, 30.841, 2),
  ('minya', 'سمالوط', 28.312, 30.71, 3),
  ('minya', 'مغاغة', 28.648, 30.842, 4),
  ('minya', 'بني مزار', 28.496, 30.8, 5),
  ('minya', 'مطاي', 28.419, 30.779, 6),
  ('minya', 'أبو قرقاص', 27.931, 30.838, 7),
  ('minya', 'دير مواس', 27.643, 30.847, 8),
  ('minya', 'العدوة', 28.68, 30.7, 9),
  ('minya', 'المنيا الجديدة', 28.08, 30.83, 10),
  ('assiut', 'أسيوط', 27.1809, 31.1837, 1),
  ('assiut', 'ديروط', 27.556, 30.808, 2),
  ('assiut', 'القوصية', 27.44, 30.817, 3),
  ('assiut', 'منفلوط', 27.31, 30.97, 4),
  ('assiut', 'أبنوب', 27.269, 31.151, 5),
  ('assiut', 'أبو تيج', 27.044, 31.319, 6),
  ('assiut', 'الغنايم', 26.99, 31.32, 7),
  ('assiut', 'البداري', 26.993, 31.416, 8),
  ('assiut', 'صدفا', 26.964, 31.376, 9),
  ('assiut', 'أسيوط الجديدة', 27.13, 31.29, 10),
  ('sohag', 'سوهاج', 26.5591, 31.6957, 1),
  ('sohag', 'أخميم', 26.562, 31.746, 2),
  ('sohag', 'جرجا', 26.338, 31.891, 3),
  ('sohag', 'طهطا', 26.769, 31.501, 4),
  ('sohag', 'طما', 26.905, 31.432, 5),
  ('sohag', 'المراغة', 26.699, 31.6, 6),
  ('sohag', 'البلينا', 26.241, 32.001, 7),
  ('sohag', 'المنشأة', 26.473, 31.805, 8),
  ('sohag', 'دار السلام', 26.25, 32.03, 9),
  ('sohag', 'جهينة', 26.67, 31.5, 10),
  ('qena', 'قنا', 26.1551, 32.716, 1),
  ('qena', 'نجع حمادي', 26.049, 32.242, 2),
  ('qena', 'دشنا', 26.127, 32.473, 3),
  ('qena', 'قوص', 25.914, 32.763, 4),
  ('qena', 'نقادة', 25.9, 32.725, 5),
  ('qena', 'أبو تشت', 26.115, 32.1, 6),
  ('qena', 'فرشوط', 26.05, 32.16, 7),
  ('qena', 'قفط', 26.0, 32.81, 8),
  ('qena', 'الوقف', 26.09, 32.32, 9),
  ('luxor', 'الأقصر', 25.6872, 32.6396, 1),
  ('luxor', 'إسنا', 25.293, 32.554, 2),
  ('luxor', 'أرمنت', 25.617, 32.541, 3),
  ('luxor', 'القرنة', 25.73, 32.61, 4),
  ('luxor', 'البياضية', 25.74, 32.72, 5),
  ('aswan', 'أسوان', 24.0889, 32.8998, 1),
  ('aswan', 'كوم أمبو', 24.452, 32.928, 2),
  ('aswan', 'إدفو', 24.978, 32.873, 3),
  ('aswan', 'دراو', 24.4, 32.92, 4),
  ('aswan', 'نصر النوبة', 24.55, 32.96, 5),
  ('aswan', 'أبو سمبل', 22.337, 31.625, 6),
  ('redsea', 'الغردقة', 27.2579, 33.8116, 1),
  ('redsea', 'سفاجا', 26.729, 33.936, 2),
  ('redsea', 'القصير', 26.104, 34.278, 3),
  ('redsea', 'مرسى علم', 25.067, 34.89, 4),
  ('redsea', 'رأس غارب', 28.357, 33.087, 5),
  ('redsea', 'الجونة', 27.395, 33.678, 6),
  ('redsea', 'شلاتين', 23.135, 35.59, 7),
  ('newvalley', 'الخارجة', 25.439, 30.5586, 1),
  ('newvalley', 'الداخلة', 25.49, 28.98, 2),
  ('newvalley', 'الفرافرة', 27.058, 27.97, 3),
  ('newvalley', 'باريس', 24.67, 30.6, 4),
  ('matrouh', 'مرسى مطروح', 31.3543, 27.2373, 1),
  ('matrouh', 'العلمين', 30.83, 28.95, 2),
  ('matrouh', 'الحمام', 30.83, 29.39, 3),
  ('matrouh', 'الضبعة', 31.03, 28.44, 4),
  ('matrouh', 'سيدي براني', 31.61, 25.92, 5),
  ('matrouh', 'السلوم', 31.55, 25.16, 6),
  ('matrouh', 'سيوة', 29.203, 25.519, 7),
  ('northsinai', 'العريش', 31.1316, 33.7984, 1),
  ('northsinai', 'الشيخ زويد', 31.216, 34.11, 2),
  ('northsinai', 'رفح', 31.28, 34.24, 3),
  ('northsinai', 'بئر العبد', 31.018, 33.0, 4),
  ('northsinai', 'الحسنة', 30.46, 33.79, 5),
  ('northsinai', 'نخل', 29.91, 33.75, 6),
  ('southsinai', 'الطور', 28.2364, 33.6254, 1),
  ('southsinai', 'شرم الشيخ', 27.9158, 34.3299, 2),
  ('southsinai', 'دهب', 28.5091, 34.5136, 3),
  ('southsinai', 'نويبع', 29.03, 34.66, 4),
  ('southsinai', 'طابا', 29.49, 34.896, 5),
  ('southsinai', 'سانت كاترين', 28.556, 33.976, 6),
  ('southsinai', 'رأس سدر', 29.59, 32.71, 7),
  ('southsinai', 'أبو زنيمة', 29.04, 33.1, 8),
  ('southsinai', 'أبو رديس', 28.89, 33.18, 9)
on conflict (governorate, name) do nothing;

alter table shops add column if not exists governorate text references eg_governorates (code);
alter table shops add column if not exists city_id int references eg_cities (id);
-- ok: inside the chosen governorate · review: outside it, confirmed by the barber · legacy: set before #304
alter table shops add column if not exists location_status text not null default 'legacy'
  check (location_status in ('ok', 'review', 'legacy'));
alter table shops add column if not exists location_source text check (location_source in ('gps', 'map'));
alter table shops add column if not exists location_accuracy_m int check (location_accuracy_m between 0 and 100000);
alter table shops add column if not exists location_updated_at timestamptz;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant select (governorate, city_id) on public.shops to anon, authenticated;
    grant select (location_status) on public.shops to authenticated;
  end if;
end $$;

/** Why a pin can't be used for this city: 'default' (the map's start point), 'outside_egypt', 'far' (outside the governorate), or null. */
create or replace function place_issue(p_city int, p_lat double precision, p_lng double precision) returns text
language plpgsql stable security definer set search_path = public as $$
declare g eg_governorates; m double precision := 0.1;   -- about 10 km of slack at the bounds
begin
  if p_lat is null or p_lng is null or p_lat not between 21 and 32 or p_lng not between 24 and 37 then return 'outside_egypt'; end if;
  if abs(p_lat - 30.0444) < 0.002 and abs(p_lng - 31.2357) < 0.002 then return 'default'; end if;
  select gv.* into g from eg_cities c join eg_governorates gv on gv.code = c.governorate where c.id = p_city;
  if g.code is null then return null; end if;
  if p_lat not between g.min_lat - m and g.max_lat + m or p_lng not between g.min_lng - m and g.max_lng + m then return 'far'; end if;
  return null;
end $$;

/**
 * The owner saves the shop's place: city (and so the governorate), the detailed address and the pin.
 * Returns the location status. A pin outside the governorate needs p_confirm_far (then 'review').
 */
create or replace function shop_set_place(p_shop uuid, p_city int, p_address text, p_lat double precision, p_lng double precision,
                                          p_source text, p_accuracy int default null, p_confirm_far boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare c eg_cities; g eg_governorates; issue text; st text := 'ok';
begin
  perform require_owner(p_shop);
  select * into c from eg_cities where id = p_city;
  if c.id is null then raise exception 'اختار المدينة.' using errcode = 'P0001'; end if;
  select * into g from eg_governorates where code = c.governorate;
  if length(trim(coalesce(p_address, ''))) < 3 then raise exception 'اكتب عنوان المحل بالتفصيل.' using errcode = 'P0001'; end if;
  if p_source not in ('gps', 'map') then raise exception 'حدد مكان المحل على الخريطة.' using errcode = 'P0001'; end if;
  issue := place_issue(p_city, p_lat, p_lng);
  if issue = 'outside_egypt' then raise exception 'مكان المحل لازم يكون جوه مصر.' using errcode = 'P0001'; end if;
  if issue = 'default' then
    raise exception 'حط الـ pin على مكان محلك بالظبط.' using errcode = 'P0001', hint = 'location_default';
  end if;
  if issue = 'far' then
    if not coalesce(p_confirm_far, false) then
      raise exception 'الموقع ده مش في محافظة %. اتأكد إن الـ pin على محلك.', g.name using errcode = 'P0001', hint = 'location_far';
    end if;
    st := 'review';
  end if;
  update shops set governorate = g.code, city_id = c.id, area = left(trim(p_address), 200), lat = p_lat, lng = p_lng,
    location_status = st, location_source = p_source, location_accuracy_m = p_accuracy, location_updated_at = now()
  where id = p_shop;
  return st;
end $$;

-- live version: 20261212000115_auto_approve_shops.sql. The pin now moves only through shop_set_place
-- (with its checks); this keeps saving the contact number and refuses a different point.
create or replace function shop_set_contact_location(p_shop uuid, p_phone text, p_lat double precision, p_lng double precision) returns void
language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  perform require_owner(p_shop);
  if coalesce(p_phone, '') !~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$' then
    raise exception 'اكتب رقم تواصل صحيح.' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between 21 and 32 or p_lng not between 24 and 37 then
    raise exception 'مكان المحل لازم يكون جوه مصر.' using errcode = 'P0001';
  end if;
  select * into s from shops where id = p_shop;
  if p_lat is distinct from s.lat or p_lng is distinct from s.lng then
    raise exception 'غيّر مكان المحل من «مكان المحل».' using errcode = 'P0001';
  end if;
  update shops set contact_phone = p_phone where id = p_shop;
end $$;

revoke all on function place_issue(int, double precision, double precision),
  shop_set_place(uuid, int, text, double precision, double precision, text, int, boolean) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function place_issue(int, double precision, double precision),
      shop_set_place(uuid, int, text, double precision, double precision, text, int, boolean) from anon;
    grant execute on function place_issue(int, double precision, double precision),
      shop_set_place(uuid, int, text, double precision, double precision, text, int, boolean) to authenticated;
  end if;
end $$;
