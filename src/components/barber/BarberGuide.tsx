'use client';
import GuideSteps from '@/components/GuideSteps';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';

/** «إزاي تستفيد من احلقلي»: everything the barber gets, in short lines (shown in «المحل»). */
const ITEMS: { icon: string; t: string; d: string; needs?: string }[] = [
  { icon: 'bell', t: 'الطلبات على موبايلك', d: 'كل حجز بيرن عندك. اقبل أو ارفض أو اقترح ميعاد تاني خلال ١٠ دقايق.' },
  { icon: 'chat', t: 'شات مع الزبون', d: 'بعد ما تقبل، اتكلم معاه وابعت صور أو رد جاهز، واعرف إنه في الطريق أو وصل.' },
  { icon: 'clock', t: 'مواعيد من غير زحمة', d: 'مواعيد كل نص ساعة على قد الكراسي المفتوحة، ولحد ١٤ يوم قدام.' },
  { icon: 'plus', t: 'زبون دخل من الشارع', d: 'سجّله بلمستين في «الأرقام»، يتحسب في دخلك ومش بيتحسب على الباقة.', needs: 'money' },
  { icon: 'chart', t: 'أرقامك كل يوم', d: 'عدد الزباين والفلوس النهارده والشهر ده، وابعت الملخص على واتساب.' },
  { icon: 'wallet', t: 'مصاريف ثابتة لوحدها', d: 'سجّل الإيجار أو أي مصروف شهري مرة، وينزل كل شهر في «الحسابات».', needs: 'money' },
  { icon: 'gift', t: 'كارت الولاء', d: '٩ زيارات والعاشرة ببلاش. تقدر تغيّر ده من بيانات المحل.' },
  { icon: 'share', t: 'اكسب شهور ببلاش', d: 'كل ١٠ زباين جداد من الـ QR بتاعك أو كود الدعوة يخلصوا أول خدمة عندك = شهر ببلاش على باقتك.' },
  { icon: 'star', t: 'تقييمات وصفحة لمحلك', d: 'الزباين بيشوفوا صورك وأسعارك وتقييماتك، وتقدر تبعت لينك محلك لأي حد.' },
];

/** `has`: the plan's features (R5.8); an item needing one the plan lacks is left out. */
export default function BarberGuide({ onTour, has = () => true }: { onTour?: () => void; has?: (f: string) => boolean }) {
  const t = useT();
  return (
    <>
    <GuideSteps audience="barber" />
    <details className="card">
      <summary><b className="row"><Icon name="star" size={20} />{t('إزاي تستفيد من احلقلي')}</b></summary>
      <div className="grid gap-2" style={{ marginTop: 10 }}>
        {onTour && <button type="button" className="btn sm ghost" onClick={onTour}><Icon name="rocket" size={18} />{t('جولة سريعة')}: {t('ابدأ الجولة')}</button>}
        {ITEMS.filter((x) => !x.needs || has(x.needs)).map((x) => (
          <div key={x.t} className="row" style={{ alignItems: 'flex-start' }}>
            <Icon name={x.icon} size={20} /><span className="grid"><b>{t(x.t)}</b><span className="small muted">{t(x.d)}</span></span>
          </div>
        ))}
      </div>
    </details>
    </>
  );
}
