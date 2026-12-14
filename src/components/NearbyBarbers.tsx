'use client';
import { fmtCode, uiLocale } from '@/lib/i18n';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSession } from '@/lib/session';
import type { LiveArea } from '@/lib/area-pages';
import { call } from '@/lib/sb';
import { fmtDist } from '@/lib/format';
import Icon from '@/components/Icon';
import ListingsSection from '@/components/ListingsSection';
import { RADII } from '@/lib/prefs';
import { usePrefs } from '@/lib/prefs-context';
import { matchesSearch } from '@/lib/search-text';
import { GPS_MESSAGE, GPS_REFRESH_INTERVAL_MS, approximate, locate, locationMoved } from '@/lib/location';
import { directionsUrl } from '@/lib/maps';
import { nearbyListings, type Listing } from '@/lib/listings';
import type { MapPoint } from '@/components/MapView';
import { DISTANCE_STEPS, NO_FILTERS, PRICE_STEPS, RATING_STEPS, filterShops, nearestShop, opensLabel, type ShopFilters } from '@/lib/shop-filters';
import { SERVICES, SERVICE_KEYS } from '@/lib/catalog';

const MapView = dynamic(() => import('@/components/MapView'), { ssr: false });

type GoogleInfo = {
  address: string | null; rating: number | null; ratingCount: number; mapsUrl: string | null; openNow: boolean | null;
  photoName: string | null; photoAuthor: { name: string; uri: string | null } | null;
};
type NearbyShop = {
  id: string; slug: string; code?: number | null; name: string; area: string; lat: number; lng: number; distanceKm: number | null; everywhere?: boolean; badge?: boolean;
  govName?: string | null; cityName?: string | null;
  placeId?: string | null; isOpen: boolean; queueLen: number; freeChairs: number; chairs: number; offer: string | null; hours: string;
  minPrice: number | null; photo: string | null; rating: number | null; ratingCount: number; google: GoogleInfo | null;
  services?: string[]; serviceNames?: string[]; featured?: boolean; featuredOrder?: number | null; opensAt?: string | null;
};
type Page = { google: 'ok' | 'off' | 'denied' | 'failed'; located: boolean; radius: number; total: number; offset: number; shops: NearbyShop[] };
type Query = { lat: number | null; lng: number | null; radius: number; q: string; gov: string };

const shopOpen = (x: NearbyShop) => x.isOpen;
const shopRating = (x: NearbyShop) => x.rating;
const num = (v: string) => (v === '' ? null : Number(v));
const LOCATION_PROMPT_KEY = 'ehlaqly:location-prompt-seen';
const BROWSE_KEY = 'ehlaqly:browse-without-location';
const NEARBY_CACHE_KEY = 'ehlaqly:nearby:last-page';
const NEARBY_CACHE_MAX_AGE = 24 * 60 * 60 * 1000;

const queryKey = (x: Query) => JSON.stringify(x);

/**
 * Nearby barbers (Location System 2.0): only shops on احلقلي, searched on the server (shops_search through /api/nearby).
 * - No location yet: say why, then GPS on tap, an area, or browsing without a location (no distances at all).
 * - An area picked by hand or a map spot: distances are marked approximate.
 * - Every change of place, radius or search cancels the request before it, and an answer for an old place is dropped.
 * - The map (MapLibre + OpenFreeMap) is optional: if it fails the list stays.
 */
export default function NearbyBarbers({ title, top, hero }: {
  /** the page question, e.g. «هتحلق فين النهارده؟» */
  title?: string;
  /** shown under the search: the running booking */
  top?: ReactNode;
  /** a second big card next to «أقرب حلاق ليك», e.g. «احجز تاني» */
  hero?: ReactNode;
} = {}) {
  const { location: loc, introDone, setLocation, clearLocation } = useSession();
  const savedGps = loc?.source === 'gps';
  const currentLocation = useRef(loc);
  currentLocation.current = loc;
  useEffect(() => {
    if (!savedGps || !navigator.permissions) return;
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (!active || pending || document.visibilityState !== 'visible' || !navigator.onLine) return;
      pending = true;
      try {
        const permission = await navigator.permissions.query({ name: 'geolocation' });
        if (!active || permission.state !== 'granted' || document.visibilityState !== 'visible') return;
        const next = await locate();
        const current = currentLocation.current;
        if (active && document.visibilityState === 'visible' && next.ok
            && current?.source === 'gps' && locationMoved(current, next)) {
          setLocation(next.lat, next.lng, current.label, 'gps', next.accuracy);
        }
      } catch { /* the saved search origin remains available */ }
      finally { pending = false; }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), GPS_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [savedGps, setLocation]);

  const [picking, setPicking] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  useEffect(() => {
    try { setBrowsing(localStorage.getItem(BROWSE_KEY) === '1'); } catch { /* storage unavailable */ }
  }, []);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const online = () => { setOffline(false); setTries((n) => n + 1); };
    const disconnected = () => setOffline(true);
    setOffline(!navigator.onLine);
    window.addEventListener('online', online);
    window.addEventListener('offline', disconnected);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', disconnected);
    };
  }, []);
  const [permissionSheet, setPermissionSheet] = useState(false);
  const permissionDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!introDone || loc || browsing) return;
    try { setPermissionSheet(localStorage.getItem(LOCATION_PROMPT_KEY) !== '1'); } catch { /* inline controls still work */ }
  }, [introDone, loc, browsing]);
  useEffect(() => {
    if (!permissionSheet) return;
    const dialog = permissionDialog.current;
    if (typeof dialog?.showModal !== 'function') { setPermissionSheet(false); return; }
    if (!dialog.open) dialog.showModal();
  }, [permissionSheet]);
  const closePermission = () => {
    try { localStorage.setItem(LOCATION_PROMPT_KEY, '1'); } catch { /* storage unavailable */ }
    permissionDialog.current?.close();
    setPermissionSheet(false);
  };
  const [areaQuery, setAreaQuery] = useState('');
  const [gov, setGov] = useState('');   // the governorate first, then its cities
  // only areas احلقلي has live shops in (owner, 2026-12-09); null = loading, false = failed
  const [liveAreas, setLiveAreas] = useState<LiveArea[] | null | false>(null);
  const [locMsg, setLocMsg] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const locationRequest = useRef(0);
  const { prefs, t } = usePrefs();
  const [radius, setRadius] = useState(prefs.radius);
  useEffect(() => { setRadius(prefs.radius); }, [prefs.radius]);
  const [widened, setWidened] = useState<{ from: number; to: number } | null>(null);
  const [filters, setFilters] = useState<ShopFilters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [q, setQ] = useState('');   // the server search text (debounced from filters.q)
  const [pages, setPages] = useState<{ key: string; data: Page; stale?: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [tries, setTries] = useState(0);
  // shortcut: the map view has no button since owner 2026-12-11 (list only); the code stays for when it comes back
  const [view, setView] = useState<'list' | 'map'>('list');
  const [mapMoved, setMapMoved] = useState<{ lat: number; lng: number } | null>(null);
  const [mapListings, setMapListings] = useState<Listing[]>([]);
  const set = (patch: Partial<ShopFilters>) => setFilters((f) => ({ ...f, ...patch }));

  const active = !!loc || browsing;
  const query: Query = { lat: loc?.lat ?? null, lng: loc?.lng ?? null, radius, q, gov: loc ? '' : gov };
  const key = queryKey(query);
  const live = useRef(key);
  live.current = key;

  useEffect(() => { const id = setTimeout(() => setQ(filters.q.trim()), 350); return () => clearTimeout(id); }, [filters.q]);
  useEffect(() => { setWidened(null); }, [loc?.lat, loc?.lng]);

  const url = (x: Query, offset: number) => {
    const p = new URLSearchParams({ radius: String(x.radius), offset: String(offset) });
    if (x.lat != null && x.lng != null) { p.set('lat', String(x.lat)); p.set('lng', String(x.lng)); }
    if (x.q) p.set('q', x.q);
    if (x.gov) p.set('gov', x.gov);
    return `/api/nearby?${p}`;
  };
  const get = (x: Query, offset: number, signal: AbortSignal) => fetch(url(x, offset), { signal, cache: 'no-store' })
    .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); return (await r.json()) as Page; });

  // the first page for this place / radius / search; the previous request is cancelled
  useEffect(() => {
    if (!active) return;
    const ctrl = new AbortController();
    const mine = key;
    setFailed(false);
    try {
      const saved = JSON.parse(localStorage.getItem(NEARBY_CACHE_KEY) ?? 'null') as { key: string; data: Page; at: number } | null;
      if (saved?.key === mine && Date.now() - saved.at < NEARBY_CACHE_MAX_AGE && Array.isArray(saved.data?.shops)) {
        setPages((old) => old?.key === mine ? old : { key: mine, data: saved.data, stale: true });
      }
    } catch { /* ignore invalid or unavailable cache */ }
    if (offline) return;
    get(JSON.parse(mine) as Query, 0, ctrl.signal)
      .then((data) => {
        if (ctrl.signal.aborted || live.current !== mine) return;
        setPages({ key: mine, data });
        try { localStorage.setItem(NEARBY_CACHE_KEY, JSON.stringify({ key: mine, data, at: Date.now() })); } catch { /* cache is optional */ }
      })
      .catch(() => { if (!ctrl.signal.aborted && live.current === mine) setFailed(true); });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key, offline, tries]);

  const stale = pages?.key === key && pages.stale === true;
  const data = pages && pages.key === key ? pages.data : null;   // never show an answer for an old place
  // nothing in the chosen distance → widen once per step, and say so (#310)
  useEffect(() => {
    if (offline || stale || !data || !data.located || data.shops.length || q) return;
    const next = RADII.find((r) => r > radius);
    if (!next) return;
    setWidened((w) => ({ from: w?.from ?? radius, to: next }));
    setRadius(next);
  }, [data, offline, radius, q, stale]);

  const more = async () => {
    if (!data) return;
    const mine = key;
    setLoadingMore(true);
    try {
      const next = await get(JSON.parse(mine) as Query, data.shops.length, new AbortController().signal);
      if (live.current === mine) setPages((p) => (p && p.key === mine ? { key: mine, data: { ...next, shops: [...p.data.shops, ...next.shops] } } : p));
    } catch { /* the button stays; the person can tap again */ }
    finally { setLoadingMore(false); }
  };

  const reset = () => { setPicking(false); setLocMsg(null); setRadius(prefs.radius); setAreaQuery(''); setFilters(NO_FILTERS); setMapMoved(null); };
  const askLocation = async () => {
    const request = ++locationRequest.current;
    setLocating(true);
    setLocMsg(t('بنحدد مكانك...'));
    const r = await locate();
    if (request !== locationRequest.current) return;
    setLocating(false);
    if (!r.ok) { setLocMsg(t(GPS_MESSAGE[r.reason])); setPicking(true); return; }
    closePermission();
    setLocation(r.lat, r.lng, 'مكانك دلوقتي', 'gps', r.accuracy);
    setBrowsing(false);
    reset();
  };
  useEffect(() => {
    if (!(picking || browsing) || liveAreas !== null) return;
    let ok = true;
    call<LiveArea[]>('areas_live').then((l) => { if (ok) setLiveAreas(l); }).catch(() => { if (ok) setLiveAreas(false); });
    return () => { ok = false; };
  }, [picking, browsing, liveAreas]);
  const cancelLocationRequest = () => {
    locationRequest.current += 1;
    setLocating(false);
  };
  const pickArea = (a: LiveArea) => {
    cancelLocationRequest(); closePermission();
    setLocation(a.lat, a.lng, a.name, 'area'); setBrowsing(false); reset();
  };
  const browse = () => {
    try { localStorage.setItem(BROWSE_KEY, '1'); } catch { /* storage unavailable */ }
    cancelLocationRequest(); closePermission(); clearLocation(); setBrowsing(true); reset();
  };
  const searchHere = () => {
    if (!mapMoved) return;
    cancelLocationRequest();
    setLocation(mapMoved.lat, mapMoved.lng, 'المنطقة على الخريطة', 'map');
    setMapMoved(null);
  };

  // external (OSM) places for the map: only with a location, inside the same radius
  useEffect(() => {
    if (view !== 'map' || !loc) { setMapListings([]); return; }
    let ok = true;
    nearbyListings(loc.lat, loc.lng, radius).then((l) => { if (ok) setMapListings(l); }).catch(() => { if (ok) setMapListings([]); });
    return () => { ok = false; };
  }, [view, loc, radius]);

  const govs = [...new Map((liveAreas || []).filter((a) => a.governorate).map((a) => [a.governorate!, a.gov_name ?? a.governorate!])).entries()];
  const areas = (liveAreas || []).filter((a) => (!gov || a.governorate === gov) && matchesSearch(`${a.name} ${t(a.name)} ${a.gov_name ?? ''}`, areaQuery));

  const areaPicker = (
    <div className="grid gap-2">
      {govs.length > 1 && <label className="field">
        <span>{t('المحافظة')}</span>
        <select className="input" value={gov} onChange={(e) => setGov(e.target.value)}>
          <option value="">{t('كل المحافظات')}</option>
          {govs.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>}
      <label className="field">
        <span>{t('ابحث عن منطقتك')}</span>
        <input className="input" type="search" value={areaQuery} onChange={(e) => setAreaQuery(e.target.value)} placeholder={t('مثال: مدينة نصر')} />
      </label>
      <div className="area-picker area-results" role="group" aria-label={t('اختار منطقتك')}>
        {areas.map((a) => <button key={a.city ?? a.name} className={`chip big${loc?.label === a.name ? ' on' : ''}`} onClick={() => pickArea(a)}>
          {t(a.name)}{!gov && a.gov_name && a.gov_name !== a.name && <small className="muted"> · {a.gov_name}</small>}</button>)}
        {liveAreas === null && <p className="muted" role="status">{t('بنجيب المناطق...')}</p>}
        {liveAreas === false && <p className="muted" role="status">{t('مقدرناش نجيب المناطق. جرّب تاني بعد شوية.')}</p>}
        {liveAreas && !liveAreas.length && <p className="muted" role="status">{t('لسه مفيش محلات على احلقلي في أي منطقة.')}</p>}
        {liveAreas && liveAreas.length > 0 && !areas.length && <p className="muted" role="status">{t('مفيش منطقة بالاسم ده.')}</p>}
      </div>
    </div>
  );

  // 1. Before any location: say why, then GPS on tap, an area, or browse without a location.
  if (!active) {
    return (
      <>
      {title && <h1 className="title home-q">{title}</h1>}
      {top}
      {permissionSheet ? (
        <dialog ref={permissionDialog} className="sheet grid gap-2.5 loc-permission" aria-labelledby="loc-permission-title"
          onCancel={(event) => { event.preventDefault(); browse(); }}>
          <Icon name="pin" size={30} />
          <h2 id="loc-permission-title" className="h3">{t('حلاقك أقرب ليك 📍')}</h2>
          <p className="muted">{t('اسمح لإحلقلي يعرف موقعك عشان نعرضلك أقرب محلات الحلاقة والمواعيد المتاحة حواليك.')}</p>
          <button type="button" className="btn lg" onClick={() => void askLocation()} disabled={locating}>{t('تفعيل الموقع')}</button>
          <button type="button" className="btn ghost" onClick={() => setPicking((value) => !value)} aria-expanded={picking}>{t('اختيار المنطقة يدويًا')}</button>
          <button type="button" className="btn ghost" onClick={browse}>{t('مش دلوقتي')}</button>
          {locMsg && <p className="note" role="status">{locMsg}</p>}
          {picking && areaPicker}
        </dialog>
      ) : (
        <section className="card grid gap-2.5 loc-ask" aria-labelledby="loc-title">
        <Icon name="pin" size={30} />
        <h2 id="loc-title" className="h3">{t('خلينا نجيبلك أقرب حلاق 💙')}</h2>
        <p className="muted">{t('محتاجين نعرف مكانك تقريبًا عشان نرتب الحلاقين بالأقرب ونحسبلك المسافة. مش بنتابع مكانك ولا بنحفظه على السيرفر.')}</p>
        <button className="btn lg" onClick={() => void askLocation()} disabled={locating}><Icon name="pin" size={20} />{t('استخدم موقعي')}</button>
        <button className="btn ghost" onClick={() => setPicking((v) => !v)} aria-expanded={picking}>{t('اختار منطقتك')}</button>
        <button className="btn ghost" onClick={browse}>{t('تصفح من غير موقع')}</button>
        {locMsg && <p className="note" role="status"><span>{locMsg}</span></p>}
        {picking && areaPicker}
      </section>
      )}
      {hero && <div className="home-hero">{hero}</div>}
      </>
    );
  }

  const all = data?.shops ?? [];
  const shops = filterShops(all, filters, { open: shopOpen, rating: shopRating });
  const nextRadius = loc ? RADII.find((r) => r > radius) : undefined;
  const near = loc && !q ? nearestShop(all) : null;
  const approx = !!loc && approximate(loc.source);
  const dist = (s: NearbyShop) => (s.everywhere ? t('متاح في كل مصر · للتجربة')
    : s.distanceKm == null ? null : `${approx ? t('حوالي') + ' ' : ''}${fmtDist(s.distanceKm)}`);
  const place = (s: NearbyShop) => [s.cityName, s.govName].filter(Boolean).join('، ');
  const toggleSort = (k: ShopFilters['sort']) => set({ sort: filters.sort === k ? 'near' : k });
  const moreCount = [filters.freeChair, filters.maxKm != null, filters.maxPrice != null, filters.minRating != null, filters.service != null].filter(Boolean).length;
  const points: MapPoint[] = [
    ...shops.filter((s) => !s.everywhere).map((s) => ({ id: `s:${s.slug}`, lat: s.lat, lng: s.lng, kind: 'ehlaqly' })),
    ...mapListings.map((l) => ({ id: `l:${l.id}`, lat: l.lat, lng: l.lng, kind: 'external' })),
  ];

  return (
    <>
      <div className="home-bar">
        <button type="button" className="area-btn" onClick={() => setPicking((v) => !v)} aria-expanded={picking} aria-label={t('غيّر المنطقة')}>
          <Icon name="pin" size={18} />
          <span className="grid"><small className="muted">{t('منطقتك')}</small><b>{loc ? t(loc.label) : t('من غير موقع')}</b></span>
          <Icon name="chevronDown" size={16} />
        </button>
        <Link href="/account" className="icon-btn" aria-label={t('الإشعارات')}><Icon name="bell" size={20} /></Link>
      </div>
      {title && <h1 className="title home-q">{title}</h1>}
      <label className="compact-search"><Icon name="search" size={19} /><span className="sr-only">{t('ابحث باسم المحل أو المنطقة أو الخدمة')}</span><input className="input" type="search" value={filters.q} onChange={(e) => set({ q: e.target.value })} placeholder={t('ابحث باسم المحل أو المنطقة أو الخدمة')} /></label>
      {picking && (
        <div className="card grid gap-2">
          <button className="btn ghost" onClick={() => void askLocation()} disabled={locating}><Icon name="pin" size={18} />{t('استخدم موقعي دلوقتي')}</button>
          {areaPicker}
          {loc && <button className="btn ghost" onClick={browse}>{t('تصفح من غير موقع')}</button>}
        </div>
      )}
      {!loc && !picking && govs.length > 0 && (
        <label className="field">
          <span>{t('المحافظة')}</span>
          <select className="input" value={gov} onChange={(e) => setGov(e.target.value)}>
            <option value="">{t('كل المحافظات')}</option>
            {govs.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </label>
      )}
      {locMsg && <p className="note" role="status"><span>{locMsg}</span></p>}
      {!loc && <p className="note small" role="note"><Icon name="info" size={16} /><span>{t('من غير موقعك مش هنقدر نحسب المسافة. اختار منطقتك أو استخدم موقعك عشان نرتبلك بالأقرب.')}</span></p>}
      {approx && <p className="note small" role="note"><Icon name="info" size={16} /><span>{loc!.source === 'map'
        ? t('المسافات تقريبية من المنطقة اللي اخترتها على الخريطة.')
        : t('المسافات تقريبية عشان اخترت المنطقة بنفسك. استخدم موقعك عشان تبقى أدق.')}</span></p>}
      {widened && widened.to === radius && <p className="note" role="status"><Icon name="pin" size={18} />
        <span>{t('مفيش محلات على بُعد {from} كيلو، فوسّعنا البحث لحد {to} كيلو.', { from: widened.from, to: widened.to })}</span></p>}
      {top}
      {(near || hero) && (
        <div className="home-hero">
          {near && (
            <Link href={`/s/${near.slug}#book`} className="hero-card near">
              <span className="hero-label"><Icon name="pin" size={16} />{t('أقرب حلاق ليك')}</span>
              <b className="hero-name">{t(near.name)}</b>
              <span className="small">
                {dist(near)}
                {' · '}
                {near.isOpen ? (near.freeChairs ? t('{freeChairs} كرسي فاضي', { freeChairs: near.freeChairs }) : t('{queueLen} في الدور', { queueLen: near.queueLen })) : t('مقفول دلوقتي')}
              </span>
              <span className="hero-cta">{near.isOpen ? t('احجز دورك') : t('احجز ميعاد')}<Icon name="chevron" size={18} /></span>
            </Link>
          )}
          {hero}
        </div>
      )}
    <section className="grid gap-2.5 compact-nearby" aria-labelledby="nearby-title">
      <div className="between compact-location">
        <div>
          <h2 id="nearby-title" className="h3">{loc ? t('الحلاقين القريبين منك') : t('حلاقين على احلقلي')}</h2>
          {loc
            ? <span className="muted small">{t('حوالين')} {t(loc.label)} {t('· لحد')} {radius} {t('كيلو')}</span>
            : data && <span className="muted small">{t('{n} محل', { n: data.total.toLocaleString(uiLocale()) })}</span>}
        </div>
      </div>
      {loc && <div className="chips" role="group" aria-label={t('المسافة')}>
        {RADII.map((r) => <button key={r} type="button" className={`chip${r === radius ? ' on' : ''}`} aria-pressed={r === radius}
          onClick={() => { setWidened(null); setRadius(r); }}>{t('{n} كيلو', { n: r })}</button>)}
      </div>}
      {view === 'map' && loc && (
        <div className="grid gap-1.5">
          <MapView label={t('خريطة الحلاقين')} cluster points={points} center={{ lat: loc.lat, lng: loc.lng, zoom: 13 }} fit={false} height={360}
            onPick={(id) => {
              if (id.startsWith('s:')) { window.location.href = `/s/${id.slice(2)}`; return; }
              document.getElementById(`listing-${id.slice(2)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
            onMove={(c) => setMapMoved({ lat: c.lat, lng: c.lng })} onFail={() => setView('list')} />
          <div className="row wrap gap-2 small muted">
            <span className="row gap-1"><i className="map-dot ehlaqly" aria-hidden="true" />{t('على احلقلي (تقدر تحجز)')}</span>
            <span className="row gap-1"><i className="map-dot external" aria-hidden="true" />{t('من الخريطة (مش بيحجز)')}</span>
          </div>
          {mapMoved && <button type="button" className="btn" onClick={searchHere}><Icon name="search" size={18} />{t('ابحث في المنطقة دي')}</button>}
        </div>
      )}
      {all.length > 0 && (
        <div className="nearby-controls">
          <div className="home-filters" role="group" aria-label={t('رتّب وفلتر')}>
            <button type="button" className={`chip${filters.sort === 'top' ? ' on' : ''}`} aria-pressed={filters.sort === 'top'} onClick={() => toggleSort('top')}><Icon name="star" size={14} />{t('التقييم')}</button>
            <button type="button" className={`chip${filters.openNow ? ' on' : ''}`} aria-pressed={filters.openNow} onClick={() => set({ openNow: !filters.openNow })}><Icon name="clock" size={14} />{t('المتاح الآن')}</button>
            <button type="button" className={`chip${filters.sort === 'cheap' ? ' on' : ''}`} aria-pressed={filters.sort === 'cheap'} onClick={() => toggleSort('cheap')}><Icon name="cash" size={14} />{t('السعر')}</button>
            <button type="button" className={`chip${moreCount ? ' on' : ''}`} aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}><Icon name="sliders" size={14} />{t('فلاتر')}{moreCount > 0 ? ` (${moreCount})` : ''}</button>
          </div>
          {showFilters && <div className="more-filters compact-filter-panel">
            <div className="more-filters-grid">
              <label className="row"><input type="checkbox" checked={filters.freeChair} onChange={(e) => set({ freeChair: e.target.checked })} />{t('فيه كرسي فاضي')}</label>
              {loc && <label className="field"><span>{t('المسافة')}</span>
                <select className="input" value={filters.maxKm ?? ''} onChange={(e) => set({ maxKm: num(e.target.value) })}>
                  <option value="">{t('أي مسافة')}</option>
                  {DISTANCE_STEPS.filter((k) => k < radius).map((k) => <option key={k} value={k}>{t('لحد {n} كيلو', { n: k })}</option>)}
                </select></label>}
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

      {offline && <p className="note warn" role="status">{t(data
        ? 'أنت مش متصل بالإنترنت حاليًا، بنعرضلك آخر بيانات محفوظة.'
        : 'أنت مش متصل بالإنترنت حاليًا.')}</p>}
      {!offline && !data && !failed && <div className="empty" aria-live="polite">{loc ? t('بندوّر على الحلاقين القريبين منك...') : t('بنجيب الحلاقين...')}</div>}

      {failed && !offline && (
        <div className="empty" role="alert">
          <b>{t('مقدرناش نجيب الحلاقين دلوقتي.')}</b>
          {t('اتأكد من النت وجرّب تاني.')}
          <button className="btn sm" onClick={() => setTries((n) => n + 1)}>{t('جرّب تاني')}</button>
        </div>
      )}

      {data && !all.length && (
        <div className="empty">
          <b>{t('لسه مفيش حلاقين في النطاق ده.')}</b>
          {nextRadius && <button className="btn sm" onClick={() => setRadius(nextRadius)}>{t('دوّر لحد')} {nextRadius} {t('كيلو')}</button>}
          <button className="btn sm ghost" onClick={() => setPicking(true)}>{t('اختار منطقة تانية')}</button>
          {loc && <button className="btn sm ghost" onClick={browse}>{t('تصفح من غير موقع')}</button>}
          {q && <button className="btn sm ghost" onClick={() => setFilters(NO_FILTERS)}>{t('امسح البحث')}</button>}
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
        const way = directionsUrl(sh.lat, sh.lng);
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
              <span><Icon name="pin" size={16} />{[g?.address || sh.area || place(sh) || t('العنوان على الخريطة'), dist(sh)].filter(Boolean).join(' · ')}</span>
              {sh.isOpen && <span><Icon name="chair" size={16} />{sh.freeChairs ? t('{freeChairs} كرسي فاضي', { freeChairs: sh.freeChairs }) : t('{queueLen} في الدور', { queueLen: sh.queueLen })}</span>}
              {sh.minPrice != null && <span><Icon name="cash" size={16} />{t('من')} {sh.minPrice.toLocaleString(uiLocale())} {t('جنيه')}</span>}
              {sh.code != null && <span className="muted">{t('كود المحل {code}', { code: fmtCode(sh.code) })}</span>}
            </div>
            {sh.offer && <span className="offer"><Icon name="gift" size={15} />{sh.offer}</span>}
            </Link>
            <div className="shop-card-actions book-row">
              <Link href={`/s/${sh.slug}#book`} className="btn"><Icon name="ticket" size={18} />{sh.isOpen ? t('احجز دورك') : t('احجز ميعاد')}</Link>
              {way && <a href={way} target="_blank" rel="noreferrer" className="btn ghost icon-only" aria-label={t('الاتجاهات')}><Icon name="pin" size={18} /></a>}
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
      {!offline && data && all.length < data.total && <button className="btn ghost" disabled={loadingMore} onClick={() => void more()}>{loadingMore ? t('لحظة...') : t('وريني محلات أكتر')}</button>}
      {data && all.length >= data.total && shops.length > 0 && nextRadius && <button className="btn ghost" onClick={() => setRadius(nextRadius)}>{t('وريني حلاقين أبعد (لحد')} {nextRadius} {t('كيلو)')}</button>}
      {/* Real barbers from OpenStreetMap who aren't on احلقلي yet: no booking, «ده محلك؟». Only with a location. */}
      {data && loc && <ListingsSection lat={loc.lat} lng={loc.lng} radius={radius} approx={approx} first={!all.length} />}
    </section>
    </>
  );
}
