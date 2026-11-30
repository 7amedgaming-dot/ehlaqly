'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { AREA_PAGES } from '@/lib/area-pages';
import { fmtDist } from '@/lib/format';
import Icon from '@/components/Icon';
import ListingsSection from '@/components/ListingsSection';
import { RADII } from '@/lib/prefs';
import { usePrefs } from '@/components/PrefsProvider';
import { matchesSearch } from '@/lib/search-text';

type GoogleInfo = {
  address: string | null; rating: number | null; ratingCount: number; mapsUrl: string | null; openNow: boolean | null;
  photoName: string | null; photoAuthor: { name: string; uri: string | null } | null;
};
type NearbyShop = {
  id: string; slug: string; name: string; area: string; lat: number; lng: number; distanceKm: number; everywhere?: boolean; badge?: boolean;
  isOpen: boolean; queueLen: number; freeChairs: number; chairs: number; offer: string | null; hours: string;
  minPrice: number | null; photo: string | null; rating: number | null; ratingCount: number; google: GoogleInfo | null;
};
type Result = { google: 'ok' | 'off' | 'denied' | 'failed'; radius: number; shops: NearbyShop[] };


type Filter = 'all' | 'open' | 'free' | 'top' | 'cheap';
const FILTERS: { k: Filter; label: string; icon: string }[] = [
  { k: 'all', label: 'الأقرب', icon: 'pin' }, { k: 'open', label: 'مفتوح دلوقتي', icon: 'clock' },
  { k: 'free', label: 'فيه كرسي فاضي', icon: 'chair' }, { k: 'top', label: 'الأعلى تقييم', icon: 'star' }, { k: 'cheap', label: 'الأرخص', icon: 'cash' },
];
function applyFilter(list: NearbyShop[], f: Filter) {
  const rate = (x: NearbyShop) => x.google?.rating ?? x.rating ?? 0;
  if (f === 'open') return list.filter((x) => x.google?.openNow ?? x.isOpen);
  if (f === 'free') return list.filter((x) => x.isOpen && x.freeChairs > 0);
  if (f === 'top') return [...list].sort((a, b) => Number(!!b.everywhere) - Number(!!a.everywhere) || rate(b) - rate(a));
  if (f === 'cheap') return [...list].sort((a, b) => Number(!!b.everywhere) - Number(!!a.everywhere) || (a.minPrice ?? 1e9) - (b.minPrice ?? 1e9));
  return list;
}
const mapsLink = (s: NearbyShop) => s.google?.mapsUrl ?? `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`;

/**
 * Nearby barbers: only shops on احلقلي (verified, trial or valid plan), nearest first.
 * Google adds photos, ratings and the address for shops linked to their place, with Google's credit.
 * Location: explain first, ask only when the customer taps; if refused, pick a Cairo area.
 */
export default function NearbyBarbers() {
  const { location: loc, locationSet: located, setLocation } = useSession();
  const [picking, setPicking] = useState(false);
  const [areaQuery, setAreaQuery] = useState('');
  const [shopQuery, setShopQuery] = useState('');
  const [locMsg, setLocMsg] = useState<string | null>(null);
  const { prefs, t } = usePrefs();
  const [radius, setRadius] = useState(prefs.radius);
  useEffect(() => { setRadius(prefs.radius); }, [prefs.radius]);
  const [data, setData] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    if (!located) return;
    const ctrl = new AbortController();
    setData(null); setFailed(false);
    fetch(`/api/nearby?lat=${loc.lat}&lng=${loc.lng}&radius=${radius}`, { signal: ctrl.signal, cache: 'no-store' })
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); return (await r.json()) as Result; })
      .then(setData)
      .catch(() => { if (!ctrl.signal.aborted) setFailed(true); });
    return () => ctrl.abort();
  }, [located, loc.lat, loc.lng, radius, tries]);

  const askLocation = () => {
    if (!('geolocation' in navigator)) { setLocMsg('الموبايل ده مش بيدعم تحديد المكان. اختار منطقتك.'); setPicking(true); return; }
    setLocMsg('بنحدد مكانك...');
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocation(p.coords.latitude, p.coords.longitude); setLocMsg(null); setPicking(false); setRadius(prefs.radius); setAreaQuery(''); setShopQuery(''); },
      () => { setLocMsg('مقدرناش نعرف مكانك. اختار منطقتك من تحت.'); setPicking(true); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 },
    );
  };
  const pickArea = (a: (typeof AREA_PAGES)[number]) => {
    setLocation(a.lat, a.lng, a.name);
    setPicking(false); setLocMsg(null); setRadius(prefs.radius); setAreaQuery(''); setShopQuery('');
  };
  const areas = AREA_PAGES.filter((a) => matchesSearch(`${a.name} ${a.slug}`, areaQuery));

  const areaPicker = (
    <div className="grid gap-2">
      <label className="field">
        <span>{t('ابحث عن منطقتك')}</span>
        <input className="input" type="search" value={areaQuery} onChange={(e) => setAreaQuery(e.target.value)} placeholder={t('مثال: مدينة نصر')} />
      </label>
      <div className="area-picker area-results" role="group" aria-label={t('اختار منطقتك')}>
        {areas.map((a) => <button key={a.name} className={`chip big${loc.label === a.name ? ' on' : ''}`} onClick={() => pickArea(a)}>{a.name}</button>)}
        {!areas.length && <p className="muted" role="status">{t('مفيش منطقة بالاسم ده.')}</p>}
      </div>
    </div>
  );

  // 1. Before any location: say why, then ask on tap.
  if (!located) {
    return (
      <section className="card grid gap-2.5 loc-ask" aria-labelledby="loc-title">
        <Icon name="pin" size={30} />
        <h2 id="loc-title" className="h3">عايز نوريك أقرب حلاقين ليك؟</h2>
        <p className="muted">محتاجين نعرف مكانك تقريبًا عشان نرتب الحلاقين بالأقرب ونحسبلك المسافة. مش بنتابع مكانك ولا بنحفظه على السيرفر.</p>
        <button className="btn lg" onClick={askLocation}><Icon name="pin" size={20} />استخدم مكاني</button>
        <button className="btn ghost" onClick={() => setPicking((v) => !v)} aria-expanded={picking}>أو اختار منطقتك</button>
        {locMsg && <p className="note" role="status"><span>{locMsg}</span></p>}
        {picking && areaPicker}
      </section>
    );
  }

  const all = data?.shops ?? [];
  const shops = applyFilter(all.filter((shop) => matchesSearch(shop.name, shopQuery)), filter);
  const nextRadius = RADII.find((r) => r > radius);

  return (
    <section className="grid gap-2.5" aria-labelledby="nearby-title">
      <div className="between">
        <div>
          <h2 id="nearby-title" className="h3">حلاقين قريبين منك</h2>
          <span className="muted small">حوالين {loc.label} · لحد {radius} كيلو</span>
        </div>
        <button className="btn sm ghost" onClick={() => setPicking((v) => !v)} aria-expanded={picking}><Icon name="pin" size={16} />غيّر</button>
      </div>
      {picking && (
        <div className="card grid gap-2">
          <button className="btn ghost" onClick={askLocation}><Icon name="pin" size={18} />استخدم مكاني دلوقتي</button>
          {areaPicker}
        </div>
      )}
      {locMsg && <p className="note" role="status"><span>{locMsg}</span></p>}
      {all.length > 0 && (
        <div className="nearby-controls">
          <label className="field"><span>{t('ابحث باسم المحل')}</span><input className="input" type="search" value={shopQuery} onChange={(e) => setShopQuery(e.target.value)} placeholder={t('اكتب اسم المحل')} /></label>
          <div className="filter-bar" role="group" aria-label="رتّب وفلتر">
          {FILTERS.map((f) => <button key={f.k} className={`chip${filter === f.k ? ' on' : ''}`} aria-pressed={filter === f.k} onClick={() => setFilter(f.k)}><Icon name={f.icon} size={16} />{f.label}</button>)}
          </div>
        </div>
      )}
      {data && all.length > 0 && !shops.length && <div className="empty">مفيش محلات مطابقة للبحث دلوقتي.<button className="btn sm ghost" onClick={() => { setFilter('all'); setShopQuery(''); }}>وريني الكل</button></div>}

      {!data && !failed && <div className="empty" aria-live="polite">بندوّر على الحلاقين القريبين منك...</div>}

      {failed && (
        <div className="empty" role="alert">
          <b>مقدرناش نجيب الحلاقين دلوقتي.</b>
          اتأكد من النت وجرّب تاني.
          <button className="btn sm" onClick={() => setTries((n) => n + 1)}>جرّب تاني</button>
        </div>
      )}

      {data && data.google === 'denied' && (
        <p className="note warn" role="status"><span>صور وتقييمات Google مش ظاهرة دلوقتي: إعداد Places API أو صلاحيات مفتاح Google محتاجة مراجعة. بيانات احلقلي والحجز شغالين عادي.</span></p>
      )}
      {data && data.google === 'failed' && (
        <p className="note" role="status"><span>صور وتقييمات Google مش متاحة دلوقتي. بيانات احلقلي والحجز شغالين عادي.</span></p>
      )}

      {data && !all.length && (
        <div className="empty">
          <b>مفيش حلاقين على احلقلي في المسافة دي لسه.</b>
          {nextRadius
            ? <button className="btn sm" onClick={() => setRadius(nextRadius)}>دوّر لحد {nextRadius} كيلو</button>
            : <span className="muted small">احلقلي لسه بيبدأ في المنطقة دي.</span>}
          <button className="btn sm ghost" onClick={() => setPicking(true)}>اختار منطقة تانية</button>
          <Link href="/barbers" className="small underline">عندك محل؟ سجّله على احلقلي</Link>
        </div>
      )}

      {!!shops.length && <div className="shop-cards nearby-cards">{shops.map((sh) => {
        const g = sh.google;
        const photo = g?.photoName ? `/api/places/photo?name=${encodeURIComponent(g.photoName)}` : sh.photo;
        const rating = g?.rating ?? sh.rating;
        const ratingCount = g ? g.ratingCount : sh.ratingCount;
        const open = g?.openNow ?? sh.isOpen;
        return (
          <article key={sh.id} className="shop-card">
            <Link href={`/s/${sh.slug}`} className="shop-card-link" aria-label={`تفاصيل ${sh.name}`}>
            <div className="shop-card-top">
              <span className={`shop-thumb${photo ? '' : ' empty'}`} aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photo ? <img src={photo} alt="" loading="lazy" /> : <b>{sh.name.replace(/^(صالون|محل|حلاق)\s+/, '').replace(/^ال/, '').charAt(0)}</b>}
              </span>
              <span className="shop-card-main">
                <b className="shop-card-name">{sh.name}{sh.badge && <span className="badge-ok" title="فريق احلقلي اتأكد من المحل"><Icon name="shield" size={14} />موثّق</span>}</b>
                <span className="market-meta">
                  {rating != null
                    ? <><b><Icon name="star" size={14} className="star" />{rating.toFixed(1)}</b><span>({ratingCount.toLocaleString('ar-EG')} تقييم{g?.rating != null ? ' على Google' : ''})</span></>
                    : <span>لسه مفيش تقييمات</span>}
                </span>
                <span className={`status ${open ? 'ok' : 'off'}`}><i aria-hidden="true" />{open ? 'مفتوح دلوقتي' : 'مقفول دلوقتي'}</span>
              </span>
            </div>
            <div className="shop-card-facts">
              <span><Icon name="pin" size={16} />{g?.address || sh.area || 'العنوان على الخريطة'} · {sh.everywhere ? 'متاح في كل مصر · للتجربة' : fmtDist(sh.distanceKm)}</span>
              {sh.isOpen && <span><Icon name="chair" size={16} />{sh.freeChairs ? `${sh.freeChairs} كرسي فاضي` : `${sh.queueLen} في الدور`}</span>}
              {sh.minPrice != null && <span><Icon name="cash" size={16} />من {sh.minPrice} جنيه</span>}
              {sh.hours && <span><Icon name="clock" size={16} />{sh.hours}</span>}
            </div>
            {sh.offer && <span className="offer"><Icon name="gift" size={15} />{sh.offer}</span>}
            <span className="shop-card-more">التفاصيل والصور والأسعار<Icon name="chevron" size={16} /></span>
            </Link>
            <div className="shop-card-actions two">
              <Link href={`/s/${sh.slug}#book`} className="btn"><Icon name="ticket" size={18} />{sh.isOpen ? 'احجز الآن' : 'احجز ميعاد'}</Link>
              <a href={mapsLink(sh)} target="_blank" rel="noreferrer" className="btn ghost"><Icon name="external" size={18} />شاهد المكان</a>
            </div>
            {g && (
              <small className="muted google-credit">
                <span className="google-mark" aria-hidden="true">G</span> العنوان والتقييم{g.photoName ? ' والصورة' : ''} من Google Maps
                {g.photoAuthor?.name && <> · الصورة: {g.photoAuthor.uri ? <a href={g.photoAuthor.uri} target="_blank" rel="noreferrer">{g.photoAuthor.name}</a> : g.photoAuthor.name}</>}
              </small>
            )}
          </article>
        );
      })}</div>}
      {data && shops.length > 0 && nextRadius && <button className="btn ghost" onClick={() => setRadius(nextRadius)}>وريني حلاقين أبعد (لحد {nextRadius} كيلو)</button>}
      {/* Real barbers from the open map who aren't on احلقلي yet: shown with booking closed (call / map / claim). */}
      {data && <ListingsSection lat={loc.lat} lng={loc.lng} first={!all.length} />}
    </section>
  );
}
