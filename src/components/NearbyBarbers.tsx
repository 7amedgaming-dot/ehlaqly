'use client';
import { uiLocale } from '@/lib/i18n';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { AREA_PAGES } from '@/lib/area-pages';
import { fmtDist } from '@/lib/format';
import Icon from '@/components/Icon';
import GoogleNearby from '@/components/GoogleNearby';
import ListingsSection from '@/components/ListingsSection';
import { RADII } from '@/lib/prefs';
import { usePrefs } from '@/components/PrefsProvider';
import { matchesSearch } from '@/lib/search-text';
import { DISTANCE_STEPS, NO_FILTERS, PRICE_STEPS, RATING_STEPS, activeFilterCount, filterShops, opensLabel, type ShopFilters, type Sort } from '@/lib/shop-filters';
import { SERVICES, SERVICE_KEYS } from '@/lib/catalog';

type GoogleInfo = {
  address: string | null; rating: number | null; ratingCount: number; mapsUrl: string | null; openNow: boolean | null;
  photoName: string | null; photoAuthor: { name: string; uri: string | null } | null;
};
type NearbyShop = {
  id: string; slug: string; name: string; area: string; lat: number; lng: number; distanceKm: number; everywhere?: boolean; badge?: boolean;
  placeId?: string | null; isOpen: boolean; queueLen: number; freeChairs: number; chairs: number; offer: string | null; hours: string;
  minPrice: number | null; photo: string | null; rating: number | null; ratingCount: number; google: GoogleInfo | null;
  services?: string[]; serviceNames?: string[]; featured?: boolean; opensAt?: string | null;
};
type Result = { google: 'ok' | 'off' | 'denied' | 'failed'; radius: number; shops: NearbyShop[] };


const SORTS: { k: Sort; label: string }[] = [
  { k: 'near', label: 'المسافة' }, { k: 'top', label: 'التقييم' }, { k: 'cheap', label: 'السعر' }, { k: 'chairs', label: 'الكراسي الفاضية' },
];
const shopOpen = (x: NearbyShop) => x.isOpen;
const shopRating = (x: NearbyShop) => x.rating;
const num = (v: string) => (v === '' ? null : Number(v));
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
  const [locMsg, setLocMsg] = useState<string | null>(null);
  const { prefs, t } = usePrefs();
  const [radius, setRadius] = useState(prefs.radius);
  useEffect(() => { setRadius(prefs.radius); }, [prefs.radius]);
  const [data, setData] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [filters, setFilters] = useState<ShopFilters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const set = (patch: Partial<ShopFilters>) => setFilters((f) => ({ ...f, ...patch }));

  useEffect(() => {
    if (!located) return;
    const ctrl = new AbortController();
    setData(null); setFailed(false);
    fetch(`/api/nearby?lat=${loc.lat}&lng=${loc.lng}&radius=${radius}`, { signal: ctrl.signal, cache: 'no-store' })
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); return (await r.json()) as Result; })
      .then((result) => { if (!ctrl.signal.aborted) setData(result); })
      .catch(() => { if (!ctrl.signal.aborted) setFailed(true); });
    return () => ctrl.abort();
  }, [located, loc.lat, loc.lng, radius, tries]);

  const askLocation = () => {
    if (!('geolocation' in navigator)) { setLocMsg(t('الموبايل ده مش بيدعم تحديد المكان. اختار منطقتك.')); setPicking(true); return; }
    setLocMsg(t('بنحدد مكانك...'));
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (!Number.isFinite(p.coords.accuracy) || p.coords.accuracy > 1000) {
          setLocMsg(t('دقة الموقع ضعيفة. اختار منطقتك من القائمة.'));
          setPicking(true);
          return;
        }
        setLocation(p.coords.latitude, p.coords.longitude); setLocMsg(null); setPicking(false); setRadius(prefs.radius); setAreaQuery(''); setFilters(NO_FILTERS); },
      () => { setLocMsg(t('مقدرناش نعرف مكانك. اختار منطقتك من تحت.')); setPicking(true); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };
  const pickArea = (a: (typeof AREA_PAGES)[number]) => {
    setLocation(a.lat, a.lng, a.name);
    setPicking(false); setLocMsg(null); setRadius(prefs.radius); setAreaQuery(''); setFilters(NO_FILTERS);
  };
  const areas = AREA_PAGES.filter((a) => matchesSearch(`${a.name} ${a.slug}`, areaQuery));

  const areaPicker = (
    <div className="grid gap-2">
      <label className="field">
        <span>{t('ابحث عن منطقتك')}</span>
        <input className="input" type="search" value={areaQuery} onChange={(e) => setAreaQuery(e.target.value)} placeholder={t('مثال: مدينة نصر')} />
      </label>
      <div className="area-picker area-results" role="group" aria-label={t('اختار منطقتك')}>
        {areas.map((a) => <button key={a.name} className={`chip big${loc.label === a.name ? ' on' : ''}`} onClick={() => pickArea(a)}>{t(a.name)}</button>)}
        {!areas.length && <p className="muted" role="status">{t('مفيش منطقة بالاسم ده.')}</p>}
      </div>
    </div>
  );

  // 1. Before any location: say why, then ask on tap.
  if (!located) {
    return (
      <section className="card grid gap-2.5 loc-ask" aria-labelledby="loc-title">
        <Icon name="pin" size={30} />
        <h2 id="loc-title" className="h3">{t('عايز نوريك أقرب حلاقين ليك؟')}</h2>
        <p className="muted">{t('محتاجين نعرف مكانك تقريبًا عشان نرتب الحلاقين بالأقرب ونحسبلك المسافة. مش بنتابع مكانك ولا بنحفظه على السيرفر.')}</p>
        <button className="btn lg" onClick={askLocation}><Icon name="pin" size={20} />{t('استخدم مكاني')}</button>
        <button className="btn ghost" onClick={() => setPicking((v) => !v)} aria-expanded={picking}>{t('أو اختار منطقتك')}</button>
        {locMsg && <p className="note" role="status"><span>{locMsg}</span></p>}
        {picking && areaPicker}
      </section>
    );
  }

  const all = data?.shops ?? [];
  const shops = filterShops(all, filters, { open: shopOpen, rating: shopRating });
  const moreOn = activeFilterCount(filters);
  const direction = filters.direction ?? (filters.sort === 'top' || filters.sort === 'chairs' ? 'desc' : 'asc');
  const nextRadius = RADII.find((r) => r > radius);

  return (
    <section className="grid gap-2.5 compact-nearby" aria-labelledby="nearby-title">
      <div className="between compact-location">
        <div>
          <h2 id="nearby-title" className="h3">{t('حلاقين قريبين منك')}</h2>
          <span className="muted small">{t('حوالين')} {t(loc.label)} {t('· لحد')} {radius} {t('كيلو')}</span>
        </div>
        <button className="btn sm ghost" onClick={() => setPicking((v) => !v)} aria-expanded={picking}><Icon name="pin" size={16} />{t('غيّر')}</button>
      </div>
      {picking && (
        <div className="card grid gap-2">
          <button className="btn ghost" onClick={askLocation}><Icon name="pin" size={18} />{t('استخدم مكاني دلوقتي')}</button>
          {areaPicker}
        </div>
      )}
      {locMsg && <p className="note" role="status"><span>{locMsg}</span></p>}
      {all.length > 0 && (
        <div className="nearby-controls">
          <label className="compact-search"><Icon name="search" size={19} /><span className="sr-only">{t('ابحث باسم المحل أو المنطقة أو الخدمة')}</span><input className="input" type="search" value={filters.q} onChange={(e) => set({ q: e.target.value })} placeholder={t('ابحث باسم المحل أو المنطقة أو الخدمة')} /></label>
          <div className="compact-nearby-sort" role="group" aria-label={t('رتّب وفلتر')}>
            <select className="input" aria-label={t('رتّب حسب')} value={filters.sort} onChange={(e) => { const sort = e.target.value as Sort; set({ sort, direction: sort === 'top' || sort === 'chairs' ? 'desc' : 'asc' }); }}>
              {SORTS.map((f) => <option key={f.k} value={f.k}>{t(f.label)}</option>)}
            </select>
            <button type="button" className="btn sm ghost" aria-label={t(direction === 'asc' ? 'تصاعدي' : 'تنازلي')} onClick={() => set({ direction: direction === 'asc' ? 'desc' : 'asc' })}>{direction === 'asc' ? '↑' : '↓'} {t(direction === 'asc' ? 'تصاعدي' : 'تنازلي')}</button>
            <button type="button" className="btn sm ghost" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>{t('فلاتر')}{moreOn > 0 ? ` (${moreOn})` : ''}</button>
          </div>
          <div className="compact-quick-filters"><button type="button" className={`chip${filters.openNow ? ' on' : ''}`} aria-pressed={filters.openNow} onClick={() => set({ openNow: !filters.openNow })}><Icon name="clock" size={14} />{t('مفتوح دلوقتي')}</button><button type="button" className={`chip${filters.freeChair ? ' on' : ''}`} aria-pressed={filters.freeChair} onClick={() => set({ freeChair: !filters.freeChair })}><Icon name="chair" size={14} />{t('فيه كرسي فاضي')}</button></div>
          {showFilters && <div className="more-filters compact-filter-panel">
            <div className="more-filters-grid">
              <label className="row"><input type="checkbox" checked={filters.openNow} onChange={(e) => set({ openNow: e.target.checked })} />{t('مفتوح دلوقتي')}</label>
              <label className="row"><input type="checkbox" checked={filters.freeChair} onChange={(e) => set({ freeChair: e.target.checked })} />{t('فيه كرسي فاضي')}</label>
              <label className="field"><span>{t('المسافة')}</span>
                <select className="input" value={filters.maxKm ?? ''} onChange={(e) => set({ maxKm: num(e.target.value) })}>
                  <option value="">{t('أي مسافة')}</option>
                  {DISTANCE_STEPS.filter((k) => k < radius).map((k) => <option key={k} value={k}>{t('لحد {n} كيلو', { n: k })}</option>)}
                </select></label>
              <label className="field"><span>{t('السعر')}</span>
                <select className="input" value={filters.maxPrice ?? ''} onChange={(e) => set({ maxPrice: num(e.target.value) })}>
                  <option value="">{t('أي سعر')}</option>
                  {PRICE_STEPS.map((k) => <option key={k} value={k}>{t('يبدأ من {n} جنيه أو أقل', { n: k })}</option>)}
                </select></label>
              <label className="field"><span>{t('التقييم')}</span>
                <select className="input" value={filters.minRating ?? ''} onChange={(e) => set({ minRating: num(e.target.value) })}>
                  <option value="">{t('أي تقييم')}</option>
                  {RATING_STEPS.map((k) => <option key={k} value={k}>{t('{n} نجوم أو أكتر', { n: k })}</option>)}
                </select></label>
              <label className="field"><span>{t('الخدمة')}</span>
                <select className="input" value={filters.service ?? ''} onChange={(e) => set({ service: e.target.value || null })}>
                  <option value="">{t('أي خدمة')}</option>
                  {SERVICE_KEYS.map((k) => <option key={k} value={k}>{t(SERVICES[k].name)}</option>)}
                </select></label>
            </div>
          </div>}
        </div>
      )}
      {data && all.length > 0 && !shops.length && <div className="empty">{t('مفيش محلات مطابقة للبحث دلوقتي.')}<button className="btn sm ghost" onClick={() => setFilters(NO_FILTERS)}>{t('وريني الكل')}</button></div>}

      {!data && !failed && <div className="empty" aria-live="polite">{t('بندوّر على الحلاقين القريبين منك...')}</div>}

      {failed && (
        <div className="empty" role="alert">
          <b>{t('مقدرناش نجيب الحلاقين دلوقتي.')}</b>
          {t('اتأكد من النت وجرّب تاني.')}
          <button className="btn sm" onClick={() => setTries((n) => n + 1)}>{t('جرّب تاني')}</button>
        </div>
      )}

      {data && !all.length && (
        <div className="empty">
          <b>{t('مفيش حلاقين على احلقلي في المسافة دي لسه.')}</b>
          {nextRadius
            ? <button className="btn sm" onClick={() => setRadius(nextRadius)}>{t('دوّر لحد')} {nextRadius} {t('كيلو')}</button>
            : <span className="muted small">{t('احلقلي لسه بيبدأ في المنطقة دي.')}</span>}
          <button className="btn sm ghost" onClick={() => setPicking(true)}>{t('اختار منطقة تانية')}</button>
          <Link href="/barbers" className="small underline">{t('عندك محل؟ سجّله على احلقلي')}</Link>
        </div>
      )}

      {!!shops.length && <div className="shop-cards nearby-cards">{shops.map((sh) => {
        const g = sh.google;
        const photo = g?.photoName ? `/api/places/photo?name=${encodeURIComponent(g.photoName)}` : sh.photo;
        const rating = sh.rating;
        const ratingCount = sh.ratingCount;
        const open = sh.isOpen;
        const opens = !open ? opensLabel(sh.opensAt, new Date(), prefs.lang === 'en' ? 'en' : 'ar') : null;
        return (
          <article key={sh.id} className={`shop-card${sh.featured ? ' featured' : ''}`}>
            <Link href={`/s/${sh.slug}`} className="shop-card-link" aria-label={t('تفاصيل {name}', { name: sh.name })}>
            <div className="shop-card-top">
              <span className={`shop-thumb${photo ? '' : ' empty'}`} aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photo ? <img src={photo} alt="" loading="lazy" /> : <Icon name="store" size={24} />}
              </span>
              <span className="shop-card-main">
                <b className="shop-card-name">{t(sh.name)}{sh.badge && <span className="badge-ok" title={t('فريق احلقلي اتأكد من المحل')}><Icon name="shield" size={14} />{t('موثّق')}</span>}</b>
                {sh.featured && <span className="featured-mark"><Icon name="star" size={13} />{t('مميّز من احلقلي')}</span>}
                <span className="market-meta">
                  {rating != null
                    ? <><b><Icon name="star" size={14} className="star" />{rating.toFixed(1)}</b><span>({ratingCount.toLocaleString(uiLocale())} {t('تقييم')})</span></>
                    : <span>{t('لسه مفيش تقييمات')}</span>}
                </span>
                <span className={`status ${open ? 'ok' : 'off'}`}><i aria-hidden="true" />{open ? t('مفتوح دلوقتي') : t('مقفول دلوقتي')}{opens ? ` · ${opens}` : ''}</span>
              </span>
            </div>
            <div className="shop-card-facts">
              <span><Icon name="pin" size={16} />{g?.address || sh.area || t('العنوان على الخريطة')} · {sh.everywhere ? t('متاح في كل مصر · للتجربة') : fmtDist(sh.distanceKm)}</span>
              {sh.isOpen && <span><Icon name="chair" size={16} />{sh.freeChairs ? t('{freeChairs} كرسي فاضي', { freeChairs: sh.freeChairs }) : t('{queueLen} في الدور', { queueLen: sh.queueLen })}</span>}
              {sh.minPrice != null && <span><Icon name="cash" size={16} />{t('من')} {sh.minPrice} {t('جنيه')}</span>}
            </div>
            {sh.offer && <span className="offer"><Icon name="gift" size={15} />{sh.offer}</span>}
            </Link>
            <div className="shop-card-actions two">
              <Link href={`/s/${sh.slug}#book`} className="btn"><Icon name="ticket" size={18} />{sh.isOpen ? t('احجز الآن') : t('احجز ميعاد')}</Link>
              <a href={mapsLink(sh)} target="_blank" rel="noreferrer" className="btn ghost"><Icon name="external" size={18} />{t('شاهد المكان')}</a>
            </div>
            {g && (
              <small className="muted google-credit">
                <span className="google-mark" aria-hidden="true">G</span> {t('العنوان')}{g.photoName ? t(' والصورة') : ''} {t('من Google Maps')}
                {g.photoAuthor?.name && <> {t('· الصورة:')} {g.photoAuthor.uri ? <a href={g.photoAuthor.uri} target="_blank" rel="noreferrer">{t(g.photoAuthor.name)}</a> : g.photoAuthor.name}</>}
              </small>
            )}
          </article>
        );
      })}</div>}
      {data && shops.length > 0 && nextRadius && <button className="btn ghost" onClick={() => setRadius(nextRadius)}>{t('وريني حلاقين أبعد (لحد')} {nextRadius} {t('كيلو)')}</button>}
      {/* Real barbers from the open map who aren't on احلقلي yet: shown with booking closed (call / map / claim). */}
      {data && <GoogleNearby lat={loc.lat} lng={loc.lng} radius={radius} linked={all.flatMap((s) => s.placeId ? [s.placeId] : [])}
        query={filters.q} fallback={<ListingsSection lat={loc.lat} lng={loc.lng} first={!all.length} />} />}
    </section>
  );
}
