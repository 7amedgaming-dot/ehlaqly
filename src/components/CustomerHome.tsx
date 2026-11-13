'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { distKm } from '@/lib/queue';
import { shopStatus, waitText } from '@/lib/format';
import ActiveBanner from '@/components/ActiveBanner';

const ShopMap = dynamic(() => import('@/components/ShopMap'), { ssr: false, loading: () => <div className="map" /> });

type Sort = 'wait' | 'near' | 'rate';

/** Customer home: one big "nearest free barber" action, then a simple list. The map is optional. */
export default function CustomerHome() {
  const { s, now } = useApp();
  const [radius, setRadius] = useState(2);
  const [sort, setSort] = useState<Sort>('wait');
  const [query, setQuery] = useState('');
  const [showMap, setShowMap] = useState(false);

  const rows = s.shops
    .filter((sh) => sh.verified)
    .map((sh) => ({ sh, d: distKm(s.me.location, sh), ...shopStatus(s, sh, now) }));
  const open = rows.filter((r) => r.cls !== 'off' && r.d <= 5);
  // "best" = shortest wait, distance breaks ties (a 2-minute walk beats a 10-minute drive)
  const best = [...open].sort((a, b) => a.wait + a.d * 5 - (b.wait + b.d * 5))[0];
  const q = query.trim();
  const list = rows
    .filter((r) => r.d <= radius && (!q || r.sh.name.includes(q) || r.sh.area.includes(q)))
    .sort((a, b) => (sort === 'near' ? a.d - b.d : sort === 'rate' ? b.sh.rating - a.sh.rating : a.wait - b.wait || a.d - b.d));
  const favNames = new Set(s.me.history.map((h) => h.shop));
  const favs = rows.filter((r) => favNames.has(r.sh.name)).slice(0, 3);

  return (
    <div className="c-pad">
      <div className="between">
        <div>
          <span className="eyebrow">{s.me.location.label}</span>
          <h1 className="title">{s.me.loggedIn ? `أهلًا يا ${s.me.name}` : 'حلاقين حواليك'}</h1>
        </div>
        {s.me.loggedIn
          ? <Link href="/account" className="points num" aria-label={`نقاطك ${s.me.points}`}>{s.me.points} نقطة</Link>
          : <Link href="/login?as=customer" className="btn sm">دخول</Link>}
      </div>

      <ActiveBanner />

      {best && (
        <Link href={`/s/${best.sh.slug}`} className="hero-card">
          <span className="eyebrow" style={{ color: 'inherit', opacity: 0.8 }}>أسرع حلاق ليك دلوقتي</span>
          <b className="hero-card-name">{best.sh.name}</b>
          <span>{best.free > 0 && best.wait <= 0 ? 'فيه كرسي فاضي دلوقتي' : `دورك بعد ${waitText(best.wait)}`} · {best.d} كم · ★ {best.sh.rating.toFixed(1)}</span>
          <span className="hero-card-cta">احجز عنده ←</span>
        </Link>
      )}

      {favs.length > 0 && (
        <section className="grid gap-2" aria-labelledby="favs">
          <h2 id="favs" className="h4">حلاقينك</h2>
          <div className="fav-row">
            {favs.map(({ sh, cls, short }) => (
              <Link key={sh.id} href={`/s/${sh.slug}`} className="fav">
                <span className="av">{sh.name.replace('صالون ', '').replace(/^ال/, '').charAt(0)}</span>
                <b>{sh.name}</b>
                <span className={`pill ${cls}`}>{short}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="field">
        <label htmlFor="q" className="sr-only">دوّر على حلاق</label>
        <input id="q" className="input" type="search" placeholder="دوّر باسم المحل أو المنطقة" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="chips">
        {([['wait', 'أقل انتظار'], ['near', 'الأقرب'], ['rate', 'الأعلى تقييم']] as [Sort, string][]).map(([k, label]) => (
          <button key={k} className={`chip${sort === k ? ' on' : ''}`} onClick={() => setSort(k)} aria-pressed={sort === k}>{label}</button>
        ))}
        <span className="muted small" style={{ marginInlineStart: 'auto' }}>في حدود</span>
        <select className="chip" aria-label="المسافة" value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
          {[1, 2, 5].map((v) => <option key={v} value={v}>{v} كم</option>)}
        </select>
      </div>

      <button className="btn ghost" onClick={() => setShowMap((v) => !v)} aria-expanded={showMap}>
        {showMap ? 'اخفي الخريطة' : 'اعرض على الخريطة'}
      </button>
      {showMap && (
        <ShopMap
          center={s.me.location}
          radiusKm={radius}
          pins={rows.map((r) => ({ id: r.sh.id, slug: r.sh.slug, lat: r.sh.lat, lng: r.sh.lng, cls: r.cls, label: r.short, far: r.d > radius, name: r.sh.name }))}
        />
      )}

      <div className="grid gap-2.5">
        {list.length ? list.map(({ sh, d, cls, txt }) => (
          <Link key={sh.id} href={`/s/${sh.slug}`} className="shop-card">
            <div className="row">
              <div className="av">{sh.name.replace('صالون ', '').replace(/^ال/, '').charAt(0)}</div>
              <div className="min-w-0 flex-1"><b className="block" style={{ fontSize: 16 }}>{sh.name}</b><span className="muted">{sh.area} · {d} كم</span></div>
              <div className="rate"><i>★</i> {sh.rating.toFixed(1)}</div>
            </div>
            <div className="row flex-wrap">
              <span className={`pill big ${cls}`}>{txt}</span>
              <span className="muted small">{sh.queue.length} مستنيين</span>
              <span className="seats" aria-hidden="true" style={{ marginInlineStart: 'auto' }}>{sh.chairs.map((c, i) => <span key={i} className={`seat ${c.status}`} />)}</span>
            </div>
            {sh.offer && <div className="offer">عرض: {sh.offer}</div>}
          </Link>
        )) : (
          <div className="empty">
            مفيش نتايج. جرّب مسافة أكبر أو اسم تاني.
            <button className="btn sm" onClick={() => { setRadius(5); setQuery(''); }}>وريني كل الحلاقين</button>
          </div>
        )}
      </div>
    </div>
  );
}
