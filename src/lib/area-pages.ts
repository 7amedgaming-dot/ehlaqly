import { CAIRO_AREAS } from './areas';

/** Web addresses for the area pages («حلاق في المعادي» → /area/maadi), for Google search. */
const SLUG: Record<string, string> = {
  'المعادي': 'maadi', 'مدينة نصر': 'nasr-city', 'مصر الجديدة': 'heliopolis', 'التجمع الخامس': 'new-cairo',
  'وسط البلد': 'downtown', 'الزمالك': 'zamalek', 'المهندسين': 'mohandessin', 'الدقي': 'dokki', 'الهرم': 'haram',
  'فيصل': 'faisal', 'شبرا': 'shubra', 'العباسية': 'abbassia', 'عين شمس': 'ain-shams', 'المقطم': 'mokattam',
  'السيدة زينب': 'sayeda-zeinab', 'حلوان': 'helwan', 'الشروق': 'shorouk', '6 أكتوبر': 'october', 'الشيخ زايد': 'sheikh-zayed',
};

export const AREA_PAGES = CAIRO_AREAS.map((a, i) => ({ ...a, slug: SLUG[a.name] ?? `area-${i + 1}` }));
export const areaBySlug = (slug: string) => AREA_PAGES.find((a) => a.slug === slug);
export const SITE = 'https://ehlaqly.vercel.app';
