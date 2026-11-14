'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { distKm, travelMin } from '@/lib/queue';
import { fmtDist, shopStatus, simpleStatus } from '@/lib/format';
import { offered, priceOf } from '@/lib/catalog';
import ActiveBanner from '@/components/ActiveBanner';
import SpeakButton from '@/components/SpeakButton';

const ShopMap = dynamic(() => import('@/components/ShopMap'), { ssr: false, loading: () => <div className="map" /> });

type Sort = 'wait' | 'near' | 'rate';

const initial = (name: string) => name.replace('صالون ', '').replace(/^ال/, '').charAt(0);

/**
 * Customer home, built for everyone (including people who don't read well):
 * one big card with the best barber right now, then a short list with colours and pictures.
 * Search, sorting and the map are tucked away under one button.
 */
export default function CustomerHome() {
  const { s, now } = useApp();
  const [radius, setRadius] = useState(2);
  const [sort, setSort] = useState<Sort>('wait');
  const [query, setQuery] = useState('');
  const [more, setMore] = useState(false);
  const [showMap, setShowMap] = useState(false);

  const rows = s.shops
    .filter((sh) => sh.verified)
    .map((sh) => ({ sh, d: distKm(s.me.location, sh), walk: travelMin(s, sh, 'walk'), ...shopStatus(s, sh, now) }));
  const open = rows.filter((r) => r.cls !== 'off' && r.d <= 5);
  // Put proximity first, then the queue estimate, so the main choice is truly nearby.
  const best = [...open].sort((a, b) => a.d + a.wait * 0.02 - (b.d + b.wait * 0.02))[0];
  const q = query.trim();
  const list = rows
    .filter((r) => r.sh.id !== best?.sh.id || more)
    .filter((r) => r.d <= radius && (!q || r.sh.name.includes(q) || r.sh.area.includes(q)))
    .sort((a, b) => (sort === 'near' ? a.d - b.d : sort === 'rate' ? b.sh.rating - a.sh.rating : a.wait - b.wait || a.d - b.d));

  const bestSay = best ? `أحسن حلاق ليك دلوقتي ${best.sh.name}. ${simpleStatus(best)}. على بعد ${fmtDist(best.d)}، ${best.walk} دقيقة مشي.` : '';

  return (
    <div className="c-pad">
      <div className="between">
        <div>
          <span className="eyebrow">📍 {s.me.location.label}</span>
          <h1 className="title">{s.me.loggedIn ? `أهلًا يا ${s.me.name} 👋` : 'حلاقين حواليك'}</h1>
        </div>
        {s.me.loggedIn
          ? <Link href="/account" className="points num" aria-label={`نقاطك ${s.me.points}`}>⭐ {s.me.points}</Link>
          : <Link href="/login?as=customer" className="btn sm">دخول</Link>}
      </div>

      <ActiveBanner />

      {best && (
        <section className="best" aria-labelledby="best-title">
          <div className="best-image" aria-hidden="true">
            {best.sh.photos?.[0] ? <img src={best.sh.photos[0]} alt="" /> : <span>💈</span>}
          </div>
          <div className="between">
            <span className="best-tag">📍 أقرب حلاق ودوره</span>
            <SpeakButton text={bestSay} />
          </div>
          <h2 id="best-title" className="best-name">{best.sh.name}</h2>
          <div className={`status-big ${best.cls}`}><i aria-hidden="true" />{simpleStatus(best)}</div>
          <div className="facts">
            <span><b aria-hidden="true">🚶</b>{best.walk} دقيقة مشي</span>
            <span><b aria-hidden="true">📍</b>{fmtDist(best.d)}</span>
            <span><b aria-hidden="true">⭐</b>{best.sh.rating.toFixed(1)}</span>
          </div>
          <Link href={`/s/${best.sh.slug}`} className="btn xl">احجز هنا</Link>
        </section>
      )}

      <div className="between">
        <h2 className="h3">{more ? 'كل الحلاقين' : 'حلاقين تانيين قريبين'}</h2>
        <button className="btn sm ghost" onClick={() => setMore((v) => !v)} aria-expanded={more}>
          {more ? 'خلاص' : '🔎 دوّر'}
        </button>
      </div>

      {more && (
        <div className="card grid gap-2">
          <label htmlFor="q" className="sr-only">دوّر على حلاق</label>
          <input id="q" className="input big" type="search" placeholder="🔎 اسم المحل أو المنطقة" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="chips">
            {([['wait', '⏱ أقل انتظار'], ['near', '📍 الأقرب'], ['rate', '⭐ الأحسن']] as [Sort, string][]).map(([k, label]) => (
              <button key={k} className={`chip big${sort === k ? ' on' : ''}`} onClick={() => setSort(k)} aria-pressed={sort === k}>{label}</button>
            ))}
          </div>
          <div className="chips">
            {[1, 2, 5].map((v) => (
              <button key={v} className={`chip big${radius === v ? ' on' : ''}`} onClick={() => setRadius(v)} aria-pressed={radius === v}>لحد {v} كيلو</button>
            ))}
          </div>
          <button className="btn ghost" onClick={() => setShowMap((v) => !v)} aria-expanded={showMap}>
            🗺️ {showMap ? 'اخفي الخريطة' : 'وريني على الخريطة'}
          </button>
          {showMap && (
            <ShopMap
              center={s.me.location}
              radiusKm={radius}
              pins={rows.map((r) => ({ id: r.sh.id, slug: r.sh.slug, lat: r.sh.lat, lng: r.sh.lng, cls: r.cls, label: r.short, far: r.d > radius, name: r.sh.name }))}
            />
          )}
        </div>
      )}

      <div className="grid gap-2.5">
        {list.length ? list.map((r) => (
          <Link key={r.sh.id} href={`/s/${r.sh.slug}`} className={`shop-row ${r.cls}`}>
            <span className={`market-photo market-photo-${r.sh.id}`} aria-hidden="true">
              {r.sh.photos?.[0] ? <img src={r.sh.photos[0]} alt="" /> : <span>💈</span>}
            </span>
            <span className="shop-row-main">
              <b>{r.sh.name}</b>
              <span className={`status ${r.cls}`}><i aria-hidden="true" />{simpleStatus(r)}</span>
              <span className="muted small">📍 {fmtDist(r.d)} · 🚶 {r.walk} دقيقة</span>
              <span className="market-meta"><b>⭐ {r.sh.rating.toFixed(1)}</b><span>·</span><span>{r.sh.reviewsCount} تقييم</span><span>·</span><span>من {Math.min(...offered(r.sh).map((k) => priceOf(r.sh, k)))} جنيه</span></span>
            </span>
            <span className="go" aria-hidden="true">‹</span>
          </Link>
        )) : (
          <div className="empty">
            مفيش حلاقين هنا.
            <button className="btn sm" onClick={() => { setRadius(5); setQuery(''); }}>وريني كل الحلاقين</button>
          </div>
        )}
      </div>
    </div>
  );
}
