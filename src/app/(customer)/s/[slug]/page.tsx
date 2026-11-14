'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { distKm, estimate, shopBySlug, travelMin } from '@/lib/queue';
import { book, hasActiveTicket } from '@/lib/actions';
import { SERVICES, SERVICE_ICON, offered, priceOf } from '@/lib/catalog';
import { clock, fmtDist, shopStatus, simpleStatus, waitText } from '@/lib/format';
import type { ServiceKey, TravelMode } from '@/lib/types';
import SpeakButton from '@/components/SpeakButton';
import ShopGallery from '@/components/ShopGallery';
import ShopReviews from '@/components/ShopReviews';

/** Shop page: see photos and reviews, pick a service by its picture, one big button to book. */
export default function ShopPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { s, now, dispatch } = useApp();
  const [svc, setSvc] = useState<ServiceKey>('hair');
  const [pref, setPref] = useState<number | null>(null);
  const [mode, setMode] = useState<TravelMode>('walk');
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shop = shopBySlug(s, slug);
  if (shop && !offered(shop).includes(svc)) setSvc(offered(shop)[0] ?? 'hair');
  if (!shop) return <div className="c-pad"><div className="empty">المحل ده مش موجود.<Link className="btn sm" href="/">رجوع للرئيسية</Link></div></div>;

  const { avail } = estimate(s, shop, now);
  const st = shopStatus(s, shop, now);
  const prefOk = pref != null && isFinite(avail[pref]) ? pref : null;
  const anyWait = avail.length ? Math.min(...avail) : Infinity;
  const est = prefOk != null ? avail[prefOk] : anyWait;
  const tr = travelMin(s, shop, mode);
  const busyTicket = hasActiveTicket(s);
  const lowWallet = s.me.wallet < shop.depositAmount;
  const price = priceOf(shop, svc);
  const d = distKm(s.me.location, shop);
  const googleUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name} ${shop.area}`)}`;

  const onBook = async () => {
    setError(null);
    if (!s.me.loggedIn) { router.push(`/login?next=/s/${shop.slug}`); return; }
    const err = dispatch((st2, r) => book(st2, r, { shopId: shop.id, service: svc, pref: prefOk, mode }));
    if (err) { setError(err); return; }
    if ('Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch { /* ignore */ }
    }
    router.push('/ticket');
  };

  const say = `${shop.name}. ${simpleStatus(st)}. ${SERVICES[svc].name} بـ ${price} جنيه. لو حجزت دلوقتي هتقعد على الكرسي ${isFinite(est) ? (est <= 0 ? 'على طول' : `بعد حوالي ${Math.ceil(est)} دقيقة`) : 'لما المحل يفتح'}.`;

  const google = (compact?: boolean) => (
    <a className={`google-review-link${compact ? ' compact' : ''}`} href={googleUrl} target="_blank" rel="noreferrer">
      <span className="google-mark" aria-hidden="true">G</span>
      <span><b>{compact ? 'افتح تقييمات جوجل للمكان' : 'شوف المكان على جوجل ماب'}</b>{!compact && <small>العنوان والصور وتقييمات جوجل</small>}</span>
      <span aria-hidden="true">↗</span>
    </a>
  );

  return (
    <div className="c-pad">
      <Link href="/" className="back">→ رجوع</Link>

      <ShopGallery shop={shop} />

      <div className="grid gap-1">
        <div className="between">
          <h1 className="title big">{shop.name}</h1>
          <SpeakButton text={say} />
        </div>
        <a href="#reviews" className="row small" style={{ color: 'inherit' }}>
          <span className="rate"><i>★</i> {shop.rating ? shop.rating.toFixed(1) : 'جديد'}</span>
          <span className="muted">({shop.reviewsCount} تقييم) · 📍 {fmtDist(d)} · {shop.area}</span>
        </a>
        <span className="muted small">🕒 {shop.hours}</span>
        {shop.offer && <span className="offer">🎁 {shop.offer}</span>}
      </div>

      {google()}

      <div className={`status-card ${st.cls}`}>
        <div className={`status-big ${st.cls}`}><i aria-hidden="true" />{simpleStatus(st)}</div>
        <div className="seats lg" aria-label={`${st.free} كرسي فاضي من ${shop.chairs.length}`}>
          {shop.chairs.map((c, i) => <span key={i} className={`seat ${c.status}`} title={c.barber} />)}
        </div>
        <span className="muted small">👥 {shop.queue.length} مستنيين في الدور</span>
      </div>

      <h2 className="h3">١. اختار الخدمة</h2>
      <div className="svc-grid">
        {offered(shop).map((k) => (
          <button key={k} className={`svc big${svc === k ? ' on' : ''}`} onClick={() => setSvc(k)} aria-pressed={svc === k}>
            <span className="svc-ico" aria-hidden="true">{SERVICE_ICON[k]}</span>
            <b>{SERVICES[k].name}</b>
            <span className="num">{priceOf(shop, k)} جنيه</span>
          </button>
        ))}
      </div>

      <h2 className="h3">٢. احجز</h2>
      <div className="summary big">
        <div className="sum-big">
          <div><span aria-hidden="true">⏱</span><small>هتقعد على الكرسي</small><b className="num">{isFinite(est) ? (est <= 0 ? 'دلوقتي' : clock(now + est * 60000)) : '—'}</b></div>
          <div><span aria-hidden="true">💵</span><small>الحساب</small><b className="num">{price} جنيه</b></div>
        </div>
        <p className="note"><span>🔔 هنبعتلك تتحرك قبل دورك بـ {tr + 5} دقيقة. مش محتاج تستنى في المحل.</span></p>
        {error && <p className="err" role="alert">{error}</p>}
        {busyTicket
          ? <Link href="/ticket" className="btn xl ghost">عندك حجز شغال، شوفه</Link>
          : <button className="btn xl" onClick={onBook} disabled={!isFinite(est) || (s.me.loggedIn && lowWallet)}>
              {s.me.loggedIn && lowWallet ? 'رصيد المحفظة مش كفاية' : '✅ احجز دوري'}
            </button>}
        <p className="muted small text-center">بيتخصم عربون {shop.depositAmount} جنيه من الحساب، وبيرجعلك لو لغيت بدري.</p>

        <button className="btn ghost" onClick={() => setMore((v) => !v)} aria-expanded={more}>{more ? 'خلاص' : '⚙️ عايز حلاق معيّن؟'}</button>
        {more && (
          <div className="grid gap-2">
            <b className="small">مع مين؟</b>
            <div className="chips">
              <button className={`chip big${prefOk == null ? ' on' : ''}`} onClick={() => setPref(null)}>أي حد فاضي · {waitText(anyWait)}</button>
              {shop.chairs.map((c, i) => (
                <button key={i} className={`chip big${prefOk === i ? ' on' : ''}`} onClick={() => setPref(i)} disabled={!isFinite(avail[i])}>
                  {c.barber} · {isFinite(avail[i]) ? waitText(avail[i]) : 'استراحة'}
                </button>
              ))}
            </div>
            <b className="small">هتيجي إزاي؟</b>
            <div className="chips">
              <button className={`chip big${mode === 'walk' ? ' on' : ''}`} onClick={() => setMode('walk')}>🚶 مشي · {travelMin(s, shop, 'walk')} د</button>
              <button className={`chip big${mode === 'car' ? ' on' : ''}`} onClick={() => setMode('car')}>🚗 عربية · {travelMin(s, shop, 'car')} د</button>
            </div>
          </div>
        )}
      </div>

      <h2 id="reviews" className="h3">⭐ التقييمات والتعليقات</h2>
      <ShopReviews shop={shop} now={now} />
      {google(true)}
    </div>
  );
}
