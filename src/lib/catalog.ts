import type { PayMethod, PlanCycle, PlanKey, ServiceKey, Shop, Ticket } from './types';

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
/** The everyday services (used for simulated walk-ins in the demo). */
export const MAIN_KEYS: ServiceKey[] = ['hair', 'beard', 'both', 'kids'];
export const MAX_PEOPLE = 5;

/** Picture for each service, so people who don't read can still choose. */
export const SERVICE_ICON: Record<ServiceKey, string> = {
  hair: 'scissors', beard: 'razor', both: 'pole', kids: 'child', wash: 'drop', style: 'wind', skin: 'face', mask: 'leaf', color: 'brush', thread: 'spool',
};
export const PAY_ICON: Record<PayMethod, string> = { app_wallet: 'wallet', vodafone_cash: 'phone', instapay: 'bank', card: 'card', cash: 'cash' };

export const priceOf = (shop: Pick<Shop, 'priceMultiplier' | 'prices'>, k: ServiceKey) =>
  shop.prices?.[k] ?? Math.round((SERVICES[k].basePrice * shop.priceMultiplier) / 5) * 5;

/** Services a shop offers: all of them, unless the owner set prices (then only the priced ones). */
export const offered = (shop: Pick<Shop, 'prices'>): ServiceKey[] =>
  shop.prices ? SERVICE_KEYS.filter((k) => shop.prices![k] != null) : SERVICE_KEYS;

/** Total time and price for several services, for `people` people (served one after the other). */
export function bundle(shop: Pick<Shop, 'priceMultiplier' | 'prices'>, keys: ServiceKey[], people = 1) {
  const ks = keys.length ? keys : (['hair'] as ServiceKey[]);
  const n = Math.max(1, Math.min(MAX_PEOPLE, Math.round(people)));
  const durationMin = ks.reduce((a, k) => a + SERVICES[k].durationMin, 0) * n;
  const price = ks.reduce((a, k) => a + priceOf(shop, k), 0) * n;
  return { keys: ks, people: n, durationMin, price };
}

/** "قص شعر + دقن" or "قص شعر × 2 أفراد" — what a booking is for, in words. */
export function servicesLabel(keys: ServiceKey[], people = 1) {
  const names = keys.map((k) => SERVICES[k].name).join(' + ');
  return people > 1 ? `${names} · ${people} أفراد` : names;
}
export const ticketLabel = (t: Pick<Ticket, 'service' | 'services' | 'people'>) =>
  servicesLabel(t.services?.length ? t.services : [t.service], t.people ?? 1);

export const PAY_METHODS: Record<PayMethod, { name: string; sub: string }> = {
  cash: { name: 'كاش', sub: 'في إيد الحلاق' },
  vodafone_cash: { name: 'فودافون كاش', sub: 'تحويل على رقم المحل' },
  instapay: { name: 'إنستاباي', sub: 'تحويل على حساب المحل' },
  card: { name: 'فيزا / ميزة', sub: 'على ماكينة المحل' },
  app_wallet: { name: 'محفظة احلقلي', sub: 'مبقتش متاحة' },
};
/** Ways to pay. The money always goes straight to the shop; احلقلي never holds it. */
export const PAY_KEYS: PayMethod[] = ['cash', 'vodafone_cash', 'instapay', 'card'];
/** Money the shop has confirmed it received (old demo sales with a method count as confirmed). */
export const isConfirmed = (x: { method: PayMethod | null; confirmed?: boolean }) => !!x.method && x.confirmed !== false;
/** What the shop keeps: price minus its own free-10th discount, plus the tip. */
export const saleTotal = (x: { price: number; tip: number; discount?: number; received?: number }) => x.received ?? x.price - (x.discount ?? 0) + x.tip;
/** The ways this shop accepts, based on the numbers the owner added. Cash is always there. */
export const shopPayKeys = (shop: Pick<Shop, 'payTo'>): PayMethod[] =>
  PAY_KEYS.filter((k) => k === 'cash' || (k === 'vodafone_cash' && !!shop.payTo?.vodafone) || (k === 'instapay' && !!shop.payTo?.instapay) || (k === 'card' && !!shop.payTo?.card));

export const REVIEW_TAGS = ['حلاقة مظبوطة', 'نضافة المكان', 'التزام بالمعاد', 'أسلوب الحلاق', 'السعر مناسب'];

export const NAMES = ['أحمد', 'محمود', 'يوسف', 'عمر', 'مصطفى', 'زياد', 'إسلام', 'خالد', 'حسن', 'مينا', 'علي', 'كريم', 'شريف', 'عبدالله', 'بيتر', 'أنس', 'سيف', 'مازن'];

export const HOME = { lat: 29.9602, lng: 31.2569, label: 'المعادي، القاهرة' };

/** Ready-made picks for common occasions. `members` books one service list per person. */
export const PACKAGES: { key: string; name: string; icon: string; members: ServiceKey[][] }[] = [
  { key: 'groom', name: 'باقة العريس', icon: 'gift', members: [['both', 'skin', 'mask', 'style']] },
  { key: 'eid', name: 'باقة العيد', icon: 'star', members: [['both', 'wash', 'style']] },
  { key: 'fresh', name: 'نضافة كاملة', icon: 'drop', members: [['hair', 'wash', 'skin']] },
  { key: 'dad', name: 'أب وابنه', icon: 'users', members: [['both'], ['kids']] },
];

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

/** Launch offer: month 1 free (trial), the first PAID month at this % off, then the normal price (plans.discount_pct). */
export const LAUNCH_DISCOUNT = 50;
export const LAUNCH_OFFER = 'أول شهر ببلاش، والتاني بنص السعر';
export const discounted = (usd: number) => Math.ceil((usd * (100 - LAUNCH_DISCOUNT)) / 100);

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
export const planOf = (key: PlanKey) => PLANS.find((p) => p.key === key) ?? PLANS[1];
/** «الفئة التالتة» / «التانية» / «الأولى». */
export const TIER_LABEL: Record<1 | 2 | 3, string> = { 1: 'الفئة الأولى', 2: 'الفئة التانية', 3: 'الفئة التالتة' };

/** A service's name: the fixed list, or a shop's own extra service (key «c<id>:<name>» carries its name). */
export const svcLabel = (k: string) =>
  SERVICES[k as ServiceKey]?.name ?? (/^c[0-9a-f]{8}:/.test(k) ? k.slice(10) : k);
