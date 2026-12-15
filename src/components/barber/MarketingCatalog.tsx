'use client';
import SaveMarketingEnquiry from './SaveMarketingEnquiry';
import { usePrefs } from '@/lib/prefs-context';
import { SOCIAL_PACKAGES, MARKETING_PACKAGES } from '@/lib/marketing-catalog';

export default function MarketingCatalog({ shopId }: { shopId: string }) {
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const copy = (ar: string, eng: string) => en ? eng : ar;
  const money = (value: number) => new Intl.NumberFormat(en ? 'en-EG' : 'ar-EG', { style: 'currency', currency: 'EGP' }).format(value);
  const contact = (details: string) => 'https://wa.me/201141036287?text=' + encodeURIComponent(copy('أهلاً بفريق MEDIA ZONE، حابب أكمل طلب خدمة تسويق من إحلقلي: ', 'Hello MEDIA ZONE, I would like to complete an Ehlaqly marketing order: ') + details);
  const renderPackage = (p: typeof SOCIAL_PACKAGES[number] | typeof MARKETING_PACKAGES[number]) => (
    <section key={p.tier} className="card grid gap-2">
      <h3 className="h3" dir="ltr">{p.tier}</h3>
      <strong>{money(p.monthlyPrice)} / {copy('شهر', 'month')} · {copy('سعر نهائي', 'final price')}</strong>
      <span>{p.designs} {copy('تصميمات', 'designs')} · {p.content} {copy('محتوى', 'content pieces')} · {p.stories} {copy('ستوري', 'stories')}</span>
      <span>{copy('إدارة فيسبوك وإنستجرام', 'Facebook and Instagram management')}</span>
      {p.edits > 0 && <span>{p.edits} {copy('مونتاج فيديو', 'video edits')}</span>}
      {p.strategy && <span>{copy('خطة تسويقية', 'Marketing strategy')}</span>}
      {p.ugc > 0 && <span>{p.ugc} UGC Reel</span>}
      {p.verifiedBenefit && <span>{copy('توثيق بعد مراجعة البيانات وأولوية الترشيحات المناسبة', 'Verification after review and priority in relevant recommendations')}</span>}
      {'advertisingValue' in p && <span>{copy('إعلانات شاملة جميع التكاليف', 'Advertising, all costs included')}: {money(p.advertisingValue)}</span>}
      <SaveMarketingEnquiry shopId={shopId} request={{ kind: 'advertisingValue' in p ? 'bundle' : 'social', tier: p.tier }} />
      <a className="btn sm" href={contact(copy('advertisingValue' in p ? 'تسويق شامل ' : 'إدارة صفحات ', 'advertisingValue' in p ? 'Full marketing ' : 'Social media ') + p.tier + ' — ' + money(p.monthlyPrice) + ' — ' + copy('30 يومًا', '30 days'))} target="_blank" rel="noopener noreferrer">{copy('كمّل الطلب على واتساب', 'Complete order on WhatsApp')}</a>
    </section>
  );
  return <div className="grid gap-3">
    <section className="card grid gap-2">
      <h2 className="h3">EHLAQLY × MEDIA ZONE</h2>
      <p>{copy('إنت اهتم بحلاقة زباينك وإحنا نهتم بتسويق محلك.', 'Focus on your customers while we help market your shop.')}</p>
      <a className="underline small" href="https://mediazone.site.je/" target="_blank" rel="noopener noreferrer">MEDIA ZONE</a>
      <p className="small muted">{copy('كل الأسعار نهائية وشاملة كل التكاليف. اختار الباقة المناسبة وكمّل تفاصيل الطلب والدفع مع فريق MEDIA ZONE على واتساب.', 'All prices are final and include every cost. Choose your package, then complete the order details and payment with MEDIA ZONE on WhatsApp.')}</p>
    </section>
    <h2 className="h3">{copy('باقات إدارة الصفحات', 'Social media packages')}</h2>
    {SOCIAL_PACKAGES.map(renderPackage)}
    <h2 className="h3">{copy('باقات التسويق الشامل', 'Full marketing packages')}</h2>
    {MARKETING_PACKAGES.map(renderPackage)}
  </div>;
}
