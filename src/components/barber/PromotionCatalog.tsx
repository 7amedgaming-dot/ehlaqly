'use client';
import { usePrefs } from '@/lib/prefs-context';
import { PROMOTION_PACKAGES } from '@/lib/promotion-catalog';

export default function PromotionCatalog() {
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const copy = (ar: string, english: string) => en ? english : ar;
  const money = (n: number) => new Intl.NumberFormat(en ? 'en-EG' : 'ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 }).format(n);
  return <div className="grid gap-2">
    <p className="small muted">{copy('عرض تعريفي بالباقات القادمة. الشراء والتفعيل غير متاحين حاليًا.', 'Preview of upcoming packages. Purchase and activation are not yet available.')}</p>
    {PROMOTION_PACKAGES.map(p => <section key={p.key} className="card grid gap-2">
      <h3 className="h3" dir="ltr">{p.name}</h3>
      <strong>{money(p.price)} {p.scope === 'none' ? copy('/ شهر', '/ month') : ''}</strong>
      <span>{copy('علامة توثيق بعد مراجعة بيانات المحل', 'Verification badge after business details are reviewed')}</span>
      <span>{copy('أولوية ضمن الترشيحات المناسبة، دون تغيير ترتيب الأقرب', 'Priority in relevant recommendations without changing distance sorting')}</span>
      {p.scope === 'local' && <span>{copy('إعلان في الصفحة الرئيسية داخل منطقة المحل لمدة 14 يومًا', 'Home page ad in the shop area for 14 days')}</span>}
      {p.scope === 'egypt' && <span>{copy('إعلان في المساحات المخصصة داخل التطبيق على مستوى مصر لمدة 30 يومًا', 'Ad in designated app placements across Egypt for 30 days')}</span>}
      {p.adDays > 0 && <span className="small muted">{copy('مدة التوثيق المصاحب تخضع للشروط النهائية للباقات.', 'The associated verification period is subject to final package terms.')}</span>}
    </section>)}
    <p className="small muted">{copy('التوثيق ليس ضمانًا لجودة الخدمة، والإعلان لا يضمن عددًا محددًا من الحجوزات.', 'Verification is not a guarantee of service quality, and ads do not guarantee a booking count.')}</p>
  </div>;
}
