import type { PlanCycle, PlanKey, ServiceKey } from './types';

export const SERVICES: Record<ServiceKey, { name: string; durationMin: number; basePrice: number }> = {
  hair: { name: 'قص شعر', durationMin: 30, basePrice: 80 },
  beard: { name: 'دقن', durationMin: 15, basePrice: 40 },
  both: { name: 'شعر ودقن', durationMin: 45, basePrice: 110 },
  kids: { name: 'حلاقة أطفال', durationMin: 20, basePrice: 60 },
  wash: { name: 'غسيل شعر', durationMin: 10, basePrice: 25 },
  style: { name: 'سشوار', durationMin: 15, basePrice: 40 },
  skin: { name: 'تنظيف بشرة', durationMin: 25, basePrice: 120 },
  mask: { name: 'ماسك للوش', durationMin: 20, basePrice: 70 },
  color: { name: 'صبغة', durationMin: 40, basePrice: 150 },
  thread: { name: 'فتلة', durationMin: 10, basePrice: 30 },
};
export const SERVICE_KEYS = Object.keys(SERVICES) as ServiceKey[];
/** The everyday services (prefilled prices for a new shop). */
export const MAIN_KEYS: ServiceKey[] = ['hair', 'beard', 'both', 'kids'];
export const MAX_PEOPLE = 5;

/** Picture for each service, so people who don't read can still choose. */
export const SERVICE_ICON: Record<ServiceKey, string> = {
  hair: 'scissors', beard: 'razor', both: 'pole', kids: 'child', wash: 'drop', style: 'wind', skin: 'face', mask: 'leaf', color: 'brush', thread: 'spool',
};

export const HOME = { lat: 29.9602, lng: 31.2569, label: 'المعادي، القاهرة' };

/** Haircut styles the customer can ask for when booking (key saved on the ticket, see tickets.style). */
export const STYLES: { key: string; name: string; en: string; beard?: boolean }[] = [
  { key: 'classic', name: 'تهذيب عادي', en: 'Classic trim' },
  { key: 'fade', name: 'فيد', en: 'Fade' },
  { key: 'low_fade', name: 'لو فيد', en: 'Low fade' },
  { key: 'skin_fade', name: 'سكين فيد', en: 'Skin fade' },
  { key: 'undercut', name: 'أندركت', en: 'Undercut' },
  { key: 'pompadour', name: 'بومبادور', en: 'Pompadour' },
  { key: 'crew', name: 'كرو كت', en: 'Crew cut' },
  { key: 'buzz', name: 'زيرو / باز كت', en: 'Buzz cut' },
  { key: 'side_part', name: 'فرق جنب', en: 'Side part' },
  { key: 'textured', name: 'تكستشر', en: 'Textured crop' },
  { key: 'beard_shape', name: 'تحديد دقن', en: 'Beard shape', beard: true },
  { key: 'beard_full', name: 'دقن كاملة متهذبة', en: 'Full beard', beard: true },
];
export const styleName = (k?: string | null) => (k ? STYLES.find((s) => s.key === k)?.name ?? k : '');

/** Launch offer: month 1 free (trial), the first PAID month 50% off (the real rule is plans.discount_pct in the database). */
export const LAUNCH_OFFER = 'أول شهر ببلاش، والتاني بنص السعر';

/**
 * احلقلي subscriptions, paid by the barber shop. Customers always use the app for free.
 * Plans differ by how many tickets the shop gets in a month (app, QR and walk-in; one per person). Yearly = 10 months' price.
 */
export const PLANS: { key: PlanKey; tier: 1 | 2 | 3; name: string; usd: number; bookings: number | null; blurb: string; extras: string[] }[] = [
  { key: 'start', tier: 3, name: 'محل بسيط', usd: 10, bookings: 500, blurb: 'محل صغير من غير كمبيوتر. الطلب يجيلك على الموبايل، تقبله وتكلّم الزبون.',
    extras: ['الطلبات على الموبايل زي أوبر', 'زرار اتصال بالزبون', 'تقفل الحجز بلمسة: خلص أو مجاش'] },
  { key: 'pro', tier: 2, name: 'محل بسيستم', usd: 20, bookings: 2000, blurb: 'سيستم كامل على الكمبيوتر أو الموبايل، بالدور والكراسي.',
    extras: ['قبول تلقائي أو تأكيد الأول', 'إشعار بكل حجز جديد', 'الكراسي والدور والوقت المتوقع'] },
  { key: 'chain', tier: 1, name: 'محل كبير', usd: 100, bookings: null, blurb: 'لصالون كبير أو أكتر من فرع. عملاء من غير حد.',
    extras: ['كل مميزات «محل بسيستم»', 'عملاء من غير حد', 'شاشة المحل للدور'] },
];
/** Features every plan has. */
export const PLAN_BASICS = ['حجز الزباين من الأبليكيشن', 'الكراسي والدور', 'الحسابات ونسبة الصنايعية', 'تقرير آخر اليوم على واتساب', 'شاشة المحل وبوستر الـ QR', 'العروض والتقييمات'];
export const planPrice = (usd: number, cycle: PlanCycle) => (cycle === 'year' ? usd * 10 : usd);
export const PLAN_EGP_PER_USD = 50;
export const planPriceEgp = (usd: number, cycle: PlanCycle) => planPrice(usd, cycle) * PLAN_EGP_PER_USD;
export const formatPlanEgp = (amount: number) => `${amount.toLocaleString('ar-EG')} جنيه`;
/** «الفئة التالتة» / «التانية» / «الأولى». */
export const TIER_LABEL: Record<1 | 2 | 3, string> = { 1: 'الفئة الأولى', 2: 'الفئة التانية', 3: 'الفئة التالتة' };

/** A service's name: the fixed list, or a shop's own extra service (key «c<id>:<name>» carries its name). */
export const svcLabel = (k: string) =>
  SERVICES[k as ServiceKey]?.name ?? (/^c[0-9a-f]{8}:/.test(k) ? k.slice(10) : k);
