import type { PayMethod, ServiceKey, Shop, Ticket } from './types';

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
  app_wallet: { name: 'محفظة احلقلي', sub: 'من رصيدك في الأبليكيشن' },
  vodafone_cash: { name: 'فودافون كاش', sub: 'أو أي محفظة موبايل' },
  instapay: { name: 'إنستاباي', sub: 'تحويل على رقم المحل، والمحل يأكد' },
  card: { name: 'فيزا / ميزة', sub: 'دفع بالكارت' },
  cash: { name: 'كاش', sub: 'تدفع للحلاق في إيده' },
};
export const PAY_KEYS = Object.keys(PAY_METHODS) as PayMethod[];

export const REVIEW_TAGS = ['حلاقة مظبوطة', 'نضافة المكان', 'التزام بالمعاد', 'أسلوب الحلاق', 'السعر مناسب'];

export const NAMES = ['أحمد', 'محمود', 'يوسف', 'عمر', 'مصطفى', 'زياد', 'إسلام', 'خالد', 'حسن', 'مينا', 'علي', 'كريم', 'شريف', 'عبدالله', 'بيتر', 'أنس', 'سيف', 'مازن'];

export const HOME = { lat: 29.9602, lng: 31.2569, label: 'المعادي، القاهرة' };
