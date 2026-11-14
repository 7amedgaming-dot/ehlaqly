'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { distKm, estimate, shopBySlug, travelMin } from '@/lib/queue';
import { book, hasActiveTicket } from '@/lib/actions';
import { MAX_PEOPLE, SERVICES, SERVICE_ICON, bundle, offered, priceOf, servicesLabel } from '@/lib/catalog';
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
  const [picked, setPicked] = useState<ServiceKey[]>(['hair']);
  const [people, setPeople] = useState(1);
  const [pref, setPref] = useState<number | null>(null);
  const [mode, setMode] = useState<TravelMode>('walk');
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shop = shopBySlug(s, slug);
  if (shop && picked.some((k) => !offered(shop).includes(k))) setPicked(picked.filter((k) => offered(shop).includes(k)));
  if (!shop) return <div className="c-pad"><div className="empty">المحل ده مش موجود.<Link className="btn sm" href="/">رجوع للرئيسية</Link></div></div>;

  const { avail } = estimate(s, shop, now);
  const st = shopStatus(s, shop, now);
  const prefOk = pref != null && isFinite(avail[pref]) ? pref : null;
  const anyWait = avail.length ? Math.min(...avail) : Infinity;
  const est = prefOk != null ? avail[prefOk] : anyWait;
  const tr = travelMin(s, shop, mode);
  const busyTicket = hasActiveTicket(s);
  const b = bundle(shop, picked, people);
  const price = b.price;
  const none = picked.length === 0;
  const toggle = (k: ServiceKey) => setPicked((cur) => {
    if (cur.includes(k)) return cur.filter((x) => x !== k);
    // "شعر ودقن" already covers hair and beard, so picking one clears the overlap
    if (k === 'both') return [...cur.filter((x) => x !== 'hair' && x !== 'beard'), k];
    if (k === 'hair' || k === 'beard') return [...cur.filter((x) => x !== 'both'), k];
    return [...cur, k];
  });
  const d = distKm(s.me.location, shop);
  const googleUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name} ${shop.area}`)}`;

  const onBook = async () => {
    setError(null);
    if (!s.me.loggedIn) { router.push(`/login?next=/s/${shop.slug}`); return; }
    if (none) { setError('اختار خدمة واحدة على الأقل.'); return; }
    const err = dispatch((st2, r) => book(st2, r, { shopId: shop.id, service: picked[0], services: picked, people, pref: prefOk, mode }));
    if (err) { setError(err); return; }
    if ('Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch { /* ignore */ }
    }
    router.push('/ticket');
  };

  const say = `${shop.name}. ${simpleStatus(st)}. ${none ? 'اختار الخدمة' : `${servicesLabel(picked, people)} بـ ${price} جنيه`}. لو حجزت دلوقتي هتقعد على الكرسي ${isFinite(est) ? (est <= 0 ? 'على طول' : `بعد حوالي ${Math.ceil(est)} دقيقة`) : 'لما المحل يفتح'}.`;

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

      <div className="between">
        <h2 className="h3">١. اختار الخدمات</h2>
        <span className="muted small">تقدر تختار أكتر من خدمة</span>
      </div>
      <div className="svc-grid three">
        {offered(shop).map((k) => {
          const on = picked.includes(k);
          return (
            <button key={k} className={`svc big${on ? ' on' : ''}`} onClick={() => toggle(k)} aria-pressed={on}>
              {on && <span className="svc-check" aria-hidden="true">✓</span>}
              <span className="svc-ico" aria-hidden="true">{SERVICE_ICON[k]}</span>
              <b>{SERVICES[k].name}</b>
              <span className="num">{priceOf(shop, k)} جنيه</span>
            </button>
          );
        })}
      </div>

      <h2 className="h3">٢. كام فرد؟</h2>
      <div className="people-pick" role="group" aria-label="عدد الأفراد">
        <button className="step" onClick={() => setPeople((n) => Math.max(1, n - 1))} disabled={people <= 1} aria-label="أقل">−</button>
        <div className="people-mid">
          <span className="people-icons" aria-hidden="true">{'👤'.repeat(people)}</span>
          <b className="num">{people === 1 ? 'فرد واحد' : people === 2 ? 'فردين' : `${people} أفراد`}</b>
        </div>
        <button className="step" onClick={() => setPeople((n) => Math.min(MAX_PEOPLE, n + 1))} disabled={people >= MAX_PEOPLE} aria-label="أكتر">+</button>
      </div>
      {people > 1 && <p className="muted small">كل فرد هياخد نفس الخدمات، وهتحلقوا ورا بعض على نفس الدور.</p>}

      <h2 className="h3">٣. احجز</h2>
      <div className="summary big">
        {!none && <div className="picked-line">{picked.map((k) => <span key={k}>{SERVICE_ICON[k]} {SERVICES[k].name}</span>)}{people > 1 && <span>👥 × {people}</span>}</div>}
        <div className="sum-big">
          <div><span aria-hidden="true">⏱</span><small>هتقعد على الكرسي</small><b className="num">{isFinite(est) ? (est <= 0 ? 'دلوقتي' : clock(now + est * 60000)) : '—'}</b></div>
          <div><span aria-hidden="true">💵</span><small>الحساب كله</small><b className="num">{price} جنيه</b></div>
        </div>
        <p className="muted small text-center">المدة حوالي {b.durationMin} دقيقة</p>
        <p className="note"><span>🔔 هنبعتلك تتحرك قبل دورك بـ {tr + 5} دقيقة. مش محتاج تستنى في المحل.</span></p>
        {error && <p className="err" role="alert">{error}</p>}
        {busyTicket
          ? <Link href="/ticket" className="btn xl ghost">عندك حجز شغال، شوفه</Link>
          : <button className="btn xl" onClick={onBook} disabled={!isFinite(est) || none}>{none ? 'اختار خدمة الأول' : '✅ احجز دوري'}</button>}
        <p className="muted small text-center">الحجز ببلاش. بتدفع للحلاق بعد ما تخلص.</p>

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
