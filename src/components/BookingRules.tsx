'use client';
// Booking Rules V4 2.7: both sides read the rules before a booking. Every line is a rule the database already applies:
// requests_tick (10 and 30 minutes), cancel, expire_grace, no_show_pause_until, no_show_object, shop_queue_cancel, take_tickets.
// shortcut: the 10 minutes of grace are written here, change it when a shop can set its own shops.grace_minutes.
import { useT } from '@/lib/prefs-context';
import Icon from './Icon';

const RULES = {
  customer: [
    'المحل بيرد خلال 10 دقايق. لو ما ردش، الطلب بيتلغي لوحده وبيوصلك إشعار.',
    'لما دورك ييجي المحل بيستناك 10 دقايق. لو اتأخرت أكتر، ممكن ترجع آخر الدور أو يتسجل عليك غياب.',
    'الغياب اللي يتسجل قبل ما الـ10 دقايق تخلص مش بيتحسب. ولو اتسجل عليك غلط، اعترض من صفحة الحجز خلال 14 يوم.',
    'مفيش غرامات ولا رسوم على الإلغاء أو الغياب.',
  ],
  barber: [
    'رد على الطلب خلال 10 دقايق، بعدها بيتلغي لوحده. الرفض مش محتاج سبب.',
    'لو اقترحت ميعاد تاني، الزبون لازم يوافق عليه، وقدامه 30 دقيقة يرد.',
    'إلغاء حجز قبلته لازم يكون بسبب، والسبب بيوصل للزبون.',
    'سجّل «مجاش» بعد 10 دقايق من ميعاد الزبون أو من ما ناديته. قبل كده الغياب مش بيتحسب عليه.',
    'اللي يغيب 3 مرات في 30 يوم بيتوقف حجزه من احلقلي 7 أيام. وهو يقدر يعترض، وفريق احلقلي بيراجع.',
    'الحجز اللي قبلته بيتحسب من باقتك حتى لو اتلغى أو الزبون مجاش.',
  ],
};

export default function BookingRules({ side }: { side: keyof typeof RULES }) {
  const t = useT();
  return (
    <div className="grid gap-2">
      {side === 'customer' && <p className="small">{t('لو مش هتقدر تيجي، إلغي من «حجوزاتي» قبل ما الخدمة تبدأ. اللي يغيب 3 مرات في 30 يوم بيتوقف حجزه من احلقلي 7 أيام.')}</p>}
      <details className="opt-fold">
        <summary><span className="row"><Icon name="info" size={18} />{t('قواعد الحجز')}</span><span aria-hidden="true" style={{ display: 'inline-flex', transform: 'rotate(-90deg)' }}><Icon name="chevron" size={16} /></span></summary>
        <ul className="grid gap-2 small">{RULES[side].map((r) => <li key={r}>{t(r)}</li>)}</ul>
      </details>
    </div>
  );
}
