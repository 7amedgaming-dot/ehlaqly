'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrefs } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import { BUNDLE_AD_VALUE, ORDER_STATUS, PAYMENT_STATUS, SOCIAL_PACKAGES, orderMessage, type MarketingOffer, type MarketingOrder } from '@/lib/marketing-catalog';

const WHATSAPP = 'https://wa.me/201141036287?text=';

export default function MarketingCatalog({ shopId }: { shopId: string }) {
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const copy = (ar: string, eng: string) => en ? eng : ar;
  const money = (value: number) => new Intl.NumberFormat(en ? 'en-EG' : 'ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 }).format(value);
  const [offers, setOffers] = useState<MarketingOffer[] | null>(null);
  const [orders, setOrders] = useState<MarketingOrder[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const keys = useRef(new Map<string, string>());

  const version = useRef(0);
  const latest = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async () => {
    const current = ++version.current;
    setFailed(false);
    try {
      const [o, mine] = await Promise.all([call<MarketingOffer[]>('marketing_offers_list'), call<MarketingOrder[]>('my_marketing_orders', { p_shop: shopId })]);
      if (current !== version.current) return;
      setOffers(o); setOrders(mine);
    } catch { if (current === version.current) setFailed(true); }
  }, [shopId]);
  useEffect(() => { void load(); }, [load]);

  async function order(offer: MarketingOffer) {
    if (busy) return;
    version.current++;
    setBusy(offer.key); setError('');
    // one request key per package until it succeeds, so a double tap or retry makes one order
    if (!keys.current.has(offer.key)) keys.current.set(offer.key, crypto.randomUUID());
    try {
      const made = await call<MarketingOrder>('marketing_order_create', { p_shop: shopId, p_key: keys.current.get(offer.key), p_offer: offer.key });
      keys.current.delete(offer.key);
      setOrders(list => [made, ...list.filter(x => x.id !== made.id)]);
      requestAnimationFrame(() => latest.current?.focus());
    } catch (e) { setError(e instanceof Error ? e.message : copy('مقدرناش نسجل الطلب. جرّب تاني.', 'Could not place the order. Try again.')); }
    finally { setBusy(null); }
  }
  async function cancel(o: MarketingOrder) {
    if (busy) return;
    version.current++;
    setBusy(o.id); setError('');
    try { const n = await call<MarketingOrder>('marketing_order_cancel', { p_order: o.id }); setOrders(list => list.map(x => x.id === n.id ? n : x)); }
    catch (e) { setError(e instanceof Error ? e.message : copy('مقدرناش نلغي الطلب.', 'Could not cancel the order.')); }
    finally { setBusy(null); }
  }

  const card = (offer: MarketingOffer) => {
    const p = SOCIAL_PACKAGES.find(x => x.tier === offer.tier);
    if (!p) return null;
    return <section key={offer.key} className="card grid gap-2">
      <h3 className="h3" dir="ltr">{offer.tier}</h3>
      <strong>{money(offer.price_egp)} / {offer.duration_days} {copy('يوم', 'days')} · {copy('سعر نهائي', 'final price')}</strong>
      <span>{p.designs} {copy('تصميمات', 'designs')} · {p.content} {copy('محتوى', 'content pieces')} · {p.stories} {copy('ستوري', 'stories')}</span>
      <span>{copy('إدارة فيسبوك وإنستجرام', 'Facebook and Instagram management')}</span>
      {p.edits > 0 && <span>{p.edits} {copy('مونتاج فيديو', 'video edits')}</span>}
      {p.strategy && <span>{copy('خطة تسويقية', 'Marketing strategy')}</span>}
      {p.ugc > 0 && <span>{p.ugc} UGC Reel</span>}
      {p.verifiedBenefit && <span>{copy('توثيق بعد مراجعة البيانات وأولوية الترشيحات المناسبة', 'Verification after review and priority in relevant recommendations')}</span>}
      {offer.kind === 'bundle' && BUNDLE_AD_VALUE[offer.tier] && <span>{copy('منها إعلانات شاملة جميع التكاليف', 'Including advertising, all costs included')}: {money(BUNDLE_AD_VALUE[offer.tier])}</span>}
      <button className="btn sm" type="button" disabled={!!busy} onClick={() => void order(offer)}>{busy === offer.key ? copy('بنسجل...', 'Placing...') : copy('اطلب الباقة', 'Order this package')}</button>
    </section>;
  };

  return <div className="grid gap-3">
    <section className="card grid gap-2">
      <h2 className="h3">EHLAQLY × MEDIA ZONE</h2>
      <p>{copy('إنت اهتم بحلاقة زباينك وإحنا نهتم بتسويق محلك.', 'Focus on your customers while we help market your shop.')}</p>
      <a className="underline small" href="https://mediazone.site.je/" target="_blank" rel="noopener noreferrer">MEDIA ZONE</a>
      <p className="small muted">{copy('كل الأسعار نهائية وشاملة كل التكاليف. اطلب الباقة، وبعدها كمّل التفاصيل والدفع مع فريق MEDIA ZONE على واتساب برقم الطلب.', 'All prices are final and include every cost. Order a package, then complete the details and payment with MEDIA ZONE on WhatsApp using the order number.')}</p>
    </section>
    {error && <p className="err small" role="alert">{error}</p>}
    {failed && <section className="card grid gap-2"><p className="small muted">{copy('مقدرناش نحمّل الباقات.', 'Could not load the packages.')}</p><button className="btn sm ghost" type="button" onClick={() => void load()}>{copy('حاول تاني', 'Try again')}</button></section>}
    {orders.length > 0 && <section className="card grid gap-2" aria-label={copy('طلباتي التسويقية', 'My marketing orders')}>
      <div className="between wrap">
        <h2 className="h3" tabIndex={-1} ref={latest}>{copy('طلباتي التسويقية', 'My marketing orders')}</h2>
        <button className="btn sm ghost" type="button" disabled={!!busy} onClick={() => void load()}>{copy('تحديث الطلبات', 'Refresh orders')}</button>
      </div>
      {orders.map(o => <div key={o.id} className="grid gap-1" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
        <div className="between"><b dir="ltr">{o.ref}</b><span className="small">{money(o.price_egp)}</span></div>
        <span className="small">{o.kind === 'bundle' ? copy('تسويق شامل', 'Full marketing') : copy('إدارة صفحات', 'Social media')} <span dir="ltr">{o.tier}</span> · {o.duration_days} {copy('يوم', 'days')}</span>
        <span className="small muted">{copy('الحالة', 'Status')}: {ORDER_STATUS[o.status][en ? 1 : 0]} · {copy('الدفع', 'Payment')}: {PAYMENT_STATUS[o.payment_status][en ? 1 : 0]}{o.starts_on ? ` · ${o.starts_on} → ${o.ends_on ?? '…'}` : ''}</span>
        {o.status !== 'cancelled' && o.status !== 'done' && <div className="row wrap">
          <a className="btn sm" href={WHATSAPP + encodeURIComponent(orderMessage(o, en))} target="_blank" rel="noopener noreferrer">{copy('كمّل على واتساب', 'Continue on WhatsApp')}</a>
          {(o.status === 'new' || o.status === 'awaiting_payment') && o.payment_status === 'unpaid' && <button className="btn sm ghost" type="button" disabled={!!busy} onClick={() => void cancel(o)}>{copy('الغي الطلب', 'Cancel order')}</button>}
        </div>}
      </div>)}
    </section>}
    {offers === null && !failed && <p className="small muted" role="status">{copy('بنحمّل الباقات...', 'Loading packages...')}</p>}
    {offers && <>
      <h2 className="h3">{copy('باقات إدارة الصفحات', 'Social media packages')}</h2>
      {offers.filter(o => o.kind === 'social').map(card)}
      <h2 className="h3">{copy('باقات التسويق الشامل', 'Full marketing packages')}</h2>
      {offers.filter(o => o.kind === 'bundle').map(card)}
    </>}
  </div>;
}
