'use client';
import { useState } from 'react';
import { usePrefs } from '@/lib/prefs-context';
import { SOCIAL_PACKAGES, MARKETING_PACKAGES, DAILY_AD_BUDGETS, AD_DURATIONS, quoteAdvertising } from '@/lib/marketing-catalog';

export default function MarketingCatalog() {
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const tr = (ar: string, eng: string) => en ? eng : ar;
  const money = (value: number) => new Intl.NumberFormat(en ? 'en-EG' : 'ar-EG', { style: 'currency', currency: 'EGP' }).format(value);
  const [daily, setDaily] = useState<number>(150);
  const [days, setDays] = useState<number>(7);
  const quote = quoteAdvertising(daily, days);
  const renderPackage = (p: typeof SOCIAL_PACKAGES[number] | typeof MARKETING_PACKAGES[number]) => (
    <section key={p.tier} className="card grid gap-2">
      <h3 className="h3" dir="ltr">{p.tier}</h3>
      <strong>{money(p.monthlyPrice)} / {tr('شهر', 'month')}</strong>
      <span>{p.designs} {tr('تصميمات', 'designs')} · {p.content} {tr('محتوى', 'content pieces')} · {p.stories} {tr('ستوري', 'stories')}</span>
      <span>{tr('إدارة فيسبوك وإنستجرام', 'Facebook and Instagram management')}</span>
      {p.edits > 0 && <span>{p.edits} {tr('مونتاج فيديو', 'video edits')}</span>}
      {p.strategy && <span>{tr('خطة تسويقية', 'Marketing strategy')}</span>}
      {p.ugc > 0 && <span>{p.ugc} UGC Reel</span>}
      {p.verifiedBenefit && <span>{tr('توثيق بعد مراجعة البيانات وأولوية الترشيحات المناسبة', 'Verification after review and priority in relevant recommendations')}</span>}
      {'advertisingValue' in p && <span>{tr('إعلانات شاملة جميع التكاليف', 'Advertising, all costs included')}: {money(p.advertisingValue)}</span>}
    </section>
  );
  return <div className="grid gap-3">
    <section className="card grid gap-2">
      <h2 className="h3">EHLAQLY × MEDIA ZONE</h2>
      <p>{tr('إنت اهتم بحلاقة زباينك وإحنا نهتم بتسويق محلك.', 'Focus on your customers while we help market your shop.')}</p>
      <a className="underline small" href="https://mediazone.site.je/" target="_blank" rel="noopener noreferrer">MEDIA ZONE</a>
      <p className="small muted">{tr('عرض تعريفي للباقات فقط. الطلب والدفع غير متاحين بعد.', 'Catalog preview only. Ordering and payment are not available yet.')}</p>
    </section>
    <h2 className="h3">{tr('باقات إدارة الصفحات', 'Social media packages')}</h2>
    {SOCIAL_PACKAGES.map(renderPackage)}
    <h2 className="h3">{tr('باقات التسويق الشامل', 'Full marketing packages')}</h2>
    {MARKETING_PACKAGES.map(renderPackage)}
    <section className="card grid gap-2">
      <h2 className="h3">{tr('حاسبة الإعلانات الممولة', 'Paid advertising calculator')}</h2>
      <p className="small muted">{tr('تقدير مبدئي وفق قواعد التسعير المقترحة، وليس عرض دفع نهائي.', 'Estimate based on proposed pricing rules, not a final payment quote.')}</p>
      <label>{tr('الميزانية اليومية', 'Daily budget')}<select className="input" value={daily} onChange={e => setDaily(Number(e.target.value))}>{DAILY_AD_BUDGETS.map(v => <option key={v} value={v}>{money(v)}</option>)}</select></label>
      <label>{tr('المدة بالأيام', 'Duration in days')}<select className="input" value={days} onChange={e => setDays(Number(e.target.value))}>{AD_DURATIONS.map(v => <option key={v} value={v}>{v}</option>)}</select></label>
      {[[tr('صافي الإعلان', 'Net ad budget'), quote.budget], [tr('العمولة الأصلية', 'Original fee'), quote.commission], [tr('خصم العمولة', 'Fee discount'), quote.discount], [tr('العمولة بعد الخصم', 'Discounted fee'), quote.finalCommission], [tr('الضريبة التقديرية', 'Estimated tax'), quote.tax], [tr('الإجمالي التقديري', 'Estimated total'), quote.total]].map(([label, amount]) => <div key={label} className="between small"><span>{label}</span><b>{money(Number(amount) / 100)}</b></div>)}
    </section>
  </div>;
}
