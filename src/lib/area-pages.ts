import { CAIRO_AREAS } from './areas';
import { kmBetween } from './shop-filters';

/** Web addresses for the area pages («حلاق في المعادي» → /area/maadi), for Google search. */
const SLUG: Record<string, string> = {
  'المعادي': 'maadi', 'مدينة نصر': 'nasr-city', 'مصر الجديدة': 'heliopolis', 'التجمع الخامس': 'new-cairo',
  'وسط البلد': 'downtown', 'الزمالك': 'zamalek', 'المهندسين': 'mohandessin', 'الدقي': 'dokki', 'الهرم': 'haram',
  'فيصل': 'faisal', 'شبرا': 'shubra', 'العباسية': 'abbassia', 'عين شمس': 'ain-shams', 'المقطم': 'mokattam',
  'السيدة زينب': 'sayeda-zeinab', 'حلوان': 'helwan', 'الشروق': 'shorouk', '6 أكتوبر': 'october', 'الشيخ زايد': 'sheikh-zayed',
  'العبور': 'obour', 'مدينتي': 'madinaty', 'إسكندرية · سموحة': 'alexandria-smouha', 'إسكندرية · ميامي': 'alexandria-miami',
  'إسكندرية · محطة الرمل': 'alexandria-raml', 'المنصورة': 'mansoura', 'طنطا': 'tanta', 'الزقازيق': 'zagazig', 'بنها': 'banha',
  'شبين الكوم': 'shebin-elkom', 'دمنهور': 'damanhour', 'كفر الشيخ': 'kafr-elsheikh', 'دمياط': 'damietta', 'بورسعيد': 'port-said',
  'الإسماعيلية': 'ismailia', 'السويس': 'suez', 'الفيوم': 'fayoum', 'بني سويف': 'beni-suef', 'المنيا': 'minya', 'أسيوط': 'assiut',
  'سوهاج': 'sohag', 'قنا': 'qena', 'الأقصر': 'luxor', 'أسوان': 'aswan', 'الغردقة': 'hurghada', 'شرم الشيخ': 'sharm-elsheikh',
};

export const AREA_PAGES = CAIRO_AREAS.map((a, i) => ({ ...a, slug: SLUG[a.name] ?? `area-${i + 1}` }));
export const areaBySlug = (slug: string) => AREA_PAGES.find((a) => a.slug === slug);
/** An area احلقلي has live shops in, from the database (`areas_live()`). */
/** A city with live shops (#310): its governorate lets the customer pick the governorate first. */
export type LiveArea = { name: string; name_en?: string | null; lat: number; lng: number; shops: number; city?: number; governorate?: string; gov_name?: string };
/** Area pages with live shops: near a live area, within the 6 km the area page lists shops in. */
export const liveAreaPages = (live: LiveArea[]) => AREA_PAGES.filter((a) => live.some((l) => kmBetween(a, l) <= 6));
export { SITE } from './site';
