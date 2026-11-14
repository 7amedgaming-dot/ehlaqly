'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { distKm, travelMin } from '@/lib/queue';
import { fmtDist, shopStatus, simpleStatus } from '@/lib/format';
import { SERVICE_KEYS, priceOf } from '@/lib/catalog';
import ActiveBanner from '@/components/ActiveBanner';
import SpeakButton from '@/components/SpeakButton';
import Icon from '@/components/Icon';

const ShopMap = dynamic(() => import('@/components/ShopMap'), { ssr: false, loading: () => <div className="map" /> });

type Sort = 'wait' | 'near' | 'rate';

/**
 * Customer home: the nearest barber with a free chair first, then a short list.
 * Search, sorting and the map stay tucked away until someone asks for them.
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
  // Close by first, then the shorter wait.
  const best = [...open].sort((a, b) => a.d + a.wait * 0.02 - (b.d + b.wait * 0.02))[0];
  const q = query.trim();
  const list = rows
    .filter((r) => r.sh.id !== best?.sh.id || more)
    .filter((r) => r.d <= radius && (!q || r.sh.name.includes(q) || r.sh.area.includes(q)))
    .sort((a, b) => (sort === 'near' ? a.d - b.d : sort === 'rate' ? b.sh.rating - a.sh.rating : a.wait - b.wait || a.d - b.d));

  const bestSay = best ? `أقرب حلاق ليك ${best.sh.name}. ${simpleStatus(best)}. على بعد ${fmtDist(best.d)}، ${best.walk} دقيقة مشي.` : '';
  const hour = new Date(now).getHours();
  const hello = hour < 12 ? 'صباح الخير' : 'مساء الخير';

  return (
    <div className="c-pad">
      <header className="between">
        <div>
          <span className="eyebrow"><Icon name="pin" size={15} />{s.me.location.label}</span>
          <h1 className="title">{s.me.loggedIn ? `${hello} يا ${s.me.name}` : 'حلاقين حواليك'}</h1>
        </div>
        {s.me.loggedIn
          ? <Link href="/account" className="points num" aria-label={`نقاطك ${s.me.points}`}><Icon name="star" size={16} />{s.me.points}</Link>
          : <Link href="/login?as=customer" className="btn sm">دخول</Link>}
      </header>

      <ActiveBanner />

      {best && (
        <section className="best" aria-labelledby="best-title">
          <div className="between">
            <span className="best-tag">أقرب حلاق ليك دلوقتي</span>
            <SpeakButton text={bestSay} />
          </div>
          <h2 id="best-title" className="best-name">{best.sh.name}</h2>
          <div className={`status-big ${best.cls}`}><i aria-hidden="true" />{simpleStatus(best)}</div>
          <div className="facts">
            <span><Icon name="walk" size={18} />{best.walk} دقيقة مشي</span>
            <span><Icon name="pin" size={18} />{fmtDist(best.d)}</span>
            <span><Icon name="star" size={18} />{best.sh.rating.toFixed(1)}</span>
          </div>
          <Link href={`/s/${best.sh.slug}`} className="btn xl">احجز عنده</Link>
        </section>
      )}

      <div className="between">
        <h2 className="h3">{more ? 'كل الحلاقين' : 'حلاقين تانيين قريبين'}</h2>
        <button className="btn sm ghost" onClick={() => setMore((v) => !v)} aria-expanded={more}>
          {more ? 'خلاص' : <><Icon name="search" size={18} />دوّر</>}
        </button>
      </div>

      {more && (
        <div className="card grid gap-3">
          <label htmlFor="q" className="sr-only">دوّر على حلاق</label>
          <input id="q" className="input big" type="search" placeholder="اسم المحل أو المنطقة" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="chips" role="group" aria-label="ترتيب">
            {([['wait', 'أقل انتظار', 'clock'], ['near', 'الأقرب', 'pin'], ['rate', 'الأعلى تقييم', 'star']] as [Sort, string, string][]).map(([k, label, ic]) => (
              <button key={k} className={`chip big${sort === k ? ' on' : ''}`} onClick={() => setSort(k)} aria-pressed={sort === k}><Icon name={ic} size={17} />{label}</button>
            ))}
          </div>
          <div className="chips" role="group" aria-label="المسافة">
            {[1, 2, 5].map((v) => (
              <button key={v} className={`chip big${radius === v ? ' on' : ''}`} onClick={() => setRadius(v)} aria-pressed={radius === v}>لحد {v} كيلو</button>
            ))}
          </div>
          <button className="btn ghost" onClick={() => setShowMap((v) => !v)} aria-expanded={showMap}>
            <Icon name="map" size={20} />{showMap ? 'اخفي الخريطة' : 'وريني على الخريطة'}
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
          <Link key={r.sh.id} href={`/s/${r.sh.slug}`} className="shop-row">
            <span className="market-photo" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {r.sh.photos?.[0] ? <img src={r.sh.photos[0]} alt="" /> : <Icon name="scissors" size={26} />}
            </span>
            <span className="shop-row-main">
              <b>{r.sh.name}</b>
              <span className={`status ${r.cls}`}><i aria-hidden="true" />{simpleStatus(r)}</span>
              <span className="market-meta">
                <b><Icon name="star" size={14} className="star" />{r.sh.rating.toFixed(1)}</b>
                <span>·</span><span>{fmtDist(r.d)}</span>
                <span>·</span><span>من {Math.min(...SERVICE_KEYS.map((k) => priceOf(r.sh, k)))} جنيه</span>
              </span>
            </span>
            <Icon name="chevron" size={22} className="go" />
          </Link>
        )) : (
          <div className="empty">
            مفيش حلاقين في المسافة دي.
            <button className="btn sm" onClick={() => { setRadius(5); setQuery(''); }}>وريني كل الحلاقين</button>
          </div>
        )}
      </div>
    </div>
  );
}
