import type { PayMethod, ServiceKey, Shop } from './types';

export const SERVICES: Record<ServiceKey, { name: string; durationMin: number; basePrice: number }> = {
  hair: { name: 'قص شعر', durationMin: 30, basePrice: 80 },
  beard: { name: 'دقن', durationMin: 15, basePrice: 40 },
  both: { name: 'شعر ودقن', durationMin: 45, basePrice: 110 },
  kids: { name: 'أطفال', durationMin: 20, basePrice: 60 },
  skin: { name: 'تنظيف بشرة', durationMin: 25, basePrice: 120 },
};
export const SERVICE_KEYS = Object.keys(SERVICES) as ServiceKey[];

/** Picture for each service, so people who don't read can still choose. */
export const SERVICE_ICON: Record<ServiceKey, string> = { hair: '✂️', beard: '🧔', both: '💈', kids: '👦', skin: '🧴' };
export const PAY_ICON: Record<PayMethod, string> = { app_wallet: '👛', vodafone_cash: '📱', instapay: '🏦', card: '💳', cash: '💵' };

export const priceOf = (shop: Pick<Shop, 'priceMultiplier' | 'prices'>, k: ServiceKey) =>
  shop.prices?.[k] ?? Math.round((SERVICES[k].basePrice * shop.priceMultiplier) / 5) * 5;

/** Services a shop offers: all of them, unless the owner set prices (then only the priced ones). */
export const offered = (shop: Pick<Shop, 'prices'>): ServiceKey[] =>
  shop.prices ? SERVICE_KEYS.filter((k) => shop.prices![k] != null) : SERVICE_KEYS;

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
