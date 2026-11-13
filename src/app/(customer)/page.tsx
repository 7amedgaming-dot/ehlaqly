'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { distKm } from '@/lib/queue';
import { shopStatus } from '@/lib/format';
import ActiveBanner from '@/components/ActiveBanner';

const ShopMap = dynamic(() => import('@/components/ShopMap'), { ssr: false, loading: () => <div className="map" /> });

type Sort = 'wait' | 'near' | 'rate';

export default function Home() {
  const { s, now } = useApp();
  const [radius, setRadius] = useState(2);
  const [sort, setSort] = useState<Sort>('wait');

  const rows = s.shops
    .filter((sh) => sh.verified)
    .map((sh) => ({ sh, d: distKm(s.me.location, sh), ...shopStatus(s, sh, now) }));
  const inRange = rows
    .filter((r) => r.d <= radius)
    .sort((a, b) => (sort === 'near' ? a.d - b.d : sort === 'rate' ? b.sh.rating - a.sh.rating : a.wait - b.wait || a.d - b.d));

  return (
    <div className="c-pad">
      <div className="between">
        <div><span className="eyebrow">موقعك (تجريبي)</span><b>{s.me.location.label}</b></div>
        {s.me.loggedIn
          ? <Link href="/account" className="points num">{s.me.points} نقطة</Link>
          : <Link href="/login" className="btn sm">تسجيل الدخول</Link>}
      </div>
      <h1 className="title">حلاقين حواليك</h1>
      <ActiveBanner />
      <ShopMap
        center={s.me.location}
        radiusKm={radius}
        pins={rows.map((r) => ({ id: r.sh.id, slug: r.sh.slug, lat: r.sh.lat, lng: r.sh.lng, cls: r.cls, label: r.short, far: r.d > radius, name: r.sh.name }))}
      />
      <div className="chips">
        <span className="lbl">الدايرة</span>
        {[1, 2, 5].map((v) => (
          <button key={v} className={`chip${radius === v ? ' on' : ''}`} onClick={() => setRadius(v)} aria-pressed={radius === v}>{v} كم</button>
        ))}
      </div>
      <div className="chips">
        <span className="lbl">رتّب</span>
        {([['wait', 'أقل انتظار'], ['near', 'الأقرب'], ['rate', 'الأعلى تقييم']] as [Sort, string][]).map(([k, label]) => (
          <button key={k} className={`chip${sort === k ? ' on' : ''}`} onClick={() => setSort(k)} aria-pressed={sort === k}>{label}</button>
        ))}
      </div>
      <div className="grid gap-2.5">
        {inRange.length ? inRange.map(({ sh, d, cls, txt }) => (
          <Link key={sh.id} href={`/s/${sh.slug}`} className="shop-card">
            <div className="row">
              <div className="av">{sh.name.replace('صالون ', '').replace(/^ال/, '').charAt(0)}</div>
              <div className="min-w-0 flex-1"><b className="block">{sh.name}</b><span className="small muted">{sh.area} · {d} كم</span></div>
              <div className="rate"><i>★</i> {sh.rating.toFixed(1)}</div>
            </div>
            <div className="row flex-wrap small muted">
              <span className="seats" aria-label="الكراسي">{sh.chairs.map((c, i) => <span key={i} className={`seat ${c.status}`} title={c.barber} />)}</span>
              <span className={`pill ${cls}`}>{txt}</span>
              <span>{sh.queue.length} في الدور</span>
            </div>
            {sh.offer && <div className="offer">عرض: {sh.offer}</div>}
          </Link>
        )) : (
          <div className="empty">
            مفيش حلاقين في المسافة دي.
            <button className="btn sm" onClick={() => setRadius(5)}>وسّع لـ 5 كم</button>
          </div>
        )}
      </div>
      <Link href="/shop" className="small muted text-center underline">عندك محل حلاقة؟ جرّب سيستم المحل</Link>
    </div>
  );
}
