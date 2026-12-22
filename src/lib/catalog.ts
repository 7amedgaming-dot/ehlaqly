import { uiLocale } from '@/lib/i18n';
import type { PlanKey, ServiceKey } from './types';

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
export const MAX_PEOPLE = 5;

/** Picture for each service, so people who don't read can still choose. */
export const SERVICE_ICON: Record<ServiceKey, string> = {
  hair: 'scissors', beard: 'razor', both: 'pole', kids: 'child', wash: 'drop', style: 'wind', skin: 'face', mask: 'leaf', color: 'brush', thread: 'spool',
};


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

/**
 * احلقلي subscriptions, paid by the barber shop. Customers always use the app for free.
 * Prices, names, tiers and monthly limits live ONLY in the database (table plans, read through plans_public;
 * see src/lib/plans.ts). Here is just the wording shown around each plan.
 */
export const PLAN_COPY: Record<PlanKey, { blurb: string; extras: string[] }> = {
  system: { blurb: 'سيستم داخلي كامل لمحلك، من غير ظهور للزباين على احلقلي ومن غير طلبات المنصة.',
    extras: ['الكاشير والفواتير والحسابات', 'الدور والكراسي والعمال', 'حجوزات يدوية بس'] },
  startup: { blurb: 'محلك يظهر للزباين على احلقلي ويوصلك طلب الحجز على الموبايل، وإنت تقبله.',
    extras: ['الطلبات على الموبايل زي أوبر', 'زرار اتصال بالزبون', 'سجل الطلبات وبيانات المحل والخدمات والأسعار'] },
  start: { blurb: 'محلك يظهر للزباين على احلقلي ويوصلك طلب الحجز على الموبايل، وإنت تقبله.',
    extras: ['الطلبات على الموبايل زي أوبر', 'زرار اتصال بالزبون', 'سجل الطلبات وبيانات المحل والخدمات والأسعار'] },
  plus: { blurb: 'سيستم كامل وحجوزات المنصة، بالدور والكراسي.',
    extras: ['قبول تلقائي أو تأكيد الأول', 'الكاشير والحسابات والعمال', 'الكراسي والدور والوقت المتوقع'] },
  pro: { blurb: 'سيستم كامل وحجوزات المنصة، بالدور والكراسي.',
    extras: ['قبول تلقائي أو تأكيد الأول', 'الكاشير والحسابات والعمال', 'الكراسي والدور والوقت المتوقع'] },
  chain: { blurb: 'كل مميزات «الاحترافي» لصالون كبير أو أكتر من فرع.',
    extras: ['كل مميزات «الاحترافي»', 'تقارير وإدارة الفروع', 'تخصيص شكل المحل والفاتورة'] },
};
/** Features every plan has. */
export const PLAN_BASICS = ['حجز الزباين من الأبليكيشن', 'طلبات الحجز على الموبايل'];
export const formatPlanEgp = (amount: number) => `${amount.toLocaleString(uiLocale())} جنيه`;

/** A service's name: the fixed list, or a shop's own extra service (key «c<id>:<name>» carries its name). */
export const svcLabel = (k: string) =>
  SERVICES[k as ServiceKey]?.name ?? (/^c[0-9a-f]{8}:/.test(k) ? k.slice(10) : k);

/** A booking's services in words; a customer who skipped them decides in the shop. Pass `t` on screens; text that is saved stays Arabic. */
export const svcList = (keys: string[] | null | undefined, t: (ar: string) => string = (ar) => ar) =>
  keys?.length ? keys.map((k) => t(svcLabel(k))).join(' + ') : t('الخدمة تتحدد في المحل');
