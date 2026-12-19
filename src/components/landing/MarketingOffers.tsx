'use client';
import { useEffect, useState } from 'react';
import { usePrefs } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import { SUPPORT } from '@/lib/support';
import { SOCIAL_PACKAGES, type MarketingOffer } from '@/lib/marketing-catalog';

/** LP3-07: the MEDIA ZONE packages (owner approved the public catalog, 2026-12-19). Prices only from the server
 * (marketing_offers_public); no checkout here, each card asks on WhatsApp with the package and the source. */
export default function MarketingOffers() {
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const [offers, setOffers] = useState<MarketingOffer[] | null>(null);
  useEffect(() => { void call<MarketingOffer[]>('marketing_offers_public').then(setOffers).catch(() => {}); }, []);
  if (!offers?.length) return null;
  const money = (v: number) => new Intl.NumberFormat(en ? 'en-EG' : 'ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 }).format(v);
  const kindName = (o: MarketingOffer) => o.kind === 'bundle' ? (en ? 'Full marketing' : 'تسويق شامل') : (en ? 'Social media' : 'إدارة صفحات');
  const ask = (o: MarketingOffer) => `https://wa.me/${SUPPORT.whatsapp}?text=${encodeURIComponent(en
    ? `Hello MEDIA ZONE, I'd like to ask about ${kindName(o)} ${o.tier} (${o.duration_days} days). (ref=landing)`
    : `أهلاً بفريق MEDIA ZONE، عايز أستفسر عن باقة ${kindName(o)} ${o.tier} (${o.duration_days} يوم). (ref=landing)`)}`;
  const card = (o: MarketingOffer) => {
    const p = SOCIAL_PACKAGES.find(x => x.tier === o.tier);
    if (!p) return null;
    return <article key={o.key} className="signature-mz-card">
      <span className="signature-small">{kindName(o)}</span>
      <h3 dir="ltr">{o.tier}</h3>
      <strong>{money(o.price_egp)} <small>/ {o.duration_days} {en ? 'days' : 'يوم'}</small></strong>
      <ul>
        <li>{p.designs} {en ? 'designs' : 'تصميم'} · {p.content} {en ? 'posts' : 'محتوى'} · {p.stories} {en ? 'stories' : 'ستوري'}</li>
        {p.edits > 0 && <li>{p.edits} {en ? 'video edits' : 'مونتاج فيديو'}</li>}
        {p.strategy && <li>{en ? 'Marketing plan' : 'خطة تسويقية'}</li>}
        {p.ugc > 0 && <li>{p.ugc} UGC Reel</li>}
        {o.kind === 'bundle' && !!o.ad_value_egp && <li>{en ? 'Ads included' : 'منها إعلانات'}: {money(o.ad_value_egp)}</li>}
      </ul>
      <a className="btn sm" href={ask(o)} target="_blank" rel="noopener noreferrer" data-lp="marketing_whatsapp:marketing">{en ? 'Ask on WhatsApp' : 'اطلب على واتساب'}</a>
    </article>;
  };
  return <div className="signature-mz" role="group" aria-label={en ? 'MEDIA ZONE packages' : 'باقات MEDIA ZONE'}>
    <p className="signature-small">{en ? 'Marketing services by MEDIA ZONE, separate from Ehlaqly plans. Final prices; details and ordering on WhatsApp.' : 'خدمات تسويق من MEDIA ZONE، منفصلة عن باقات احلقلي. الأسعار نهائية، والتفاصيل والطلب على واتساب.'}</p>
    <div className="signature-mz-grid">{offers.map(card)}</div>
  </div>;
}
