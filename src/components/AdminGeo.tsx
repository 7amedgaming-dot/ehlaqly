'use client';
// Admin 2.0 §18: where احلقلي is. Registered shops on a map by state, booking demand per ~5 km cell (counts only),
// areas without a live shop, pins outside Egypt and possible duplicates. Map listings are counted apart and never
// drawn as shops that take bookings.
import { useEffect, useRef, useState } from 'react';
import type { LayerGroup, Map } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { Loading } from '@/components/ui';
import Icon from './Icon';

type Shop = { id: string; name: string; area: string; lat: number; lng: number; plan: string | null; state: string; sub: string; b30: number };
type Geo = { shops: Shop[]; totals: { shops: number; live: number; paying: number; bookings_30d: number };
  by_area: { area: string; shops: number; live: number; paying: number; bookings_30d: number; listings: number }[];
  demand: { lat: number; lng: number; n: number }[]; listings: number; uncovered: string[];
  bad_pins: { id: string; name: string; lat: number; lng: number }[]; duplicates: { a: { id: string; name: string }; b: { id: string; name: string }; m: number }[] };
const STATE: Record<string, [string, string]> = { live: ['ظاهر وبيستقبل حجوزات', '#1f9d55'], off: ['مش ظاهر', '#8a8a8a'],
  hidden: ['مخفي من الإدارة', '#d97706'], suspended: ['موقوف', '#c0392b'] };
const PLAN: Record<string, string> = { system: 'سيستم', start: 'الأساسي', pro: 'الاحترافي', chain: 'بيزنس' };
const n = (x: number) => Number(x).toLocaleString(uiLocale());
const detail = (id: string) => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: id }));

export default function AdminGeo() {
  const t = useT();
  const [f, setF] = useState({ plan: '', state: '', area: '' });
  const [g, setG] = useState<Geo | null>(null);
  const [areas, setAreas] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    void call<Geo>('admin_geo', { p_plan: f.plan || null, p_state: f.state || null, p_area: f.area || null })
      // a reply without the fields (an empty answer) shows nothing rather than breaking the page
      .then((d) => { if (!live || !d?.totals) return; setG(d); setErr(null); if (!f.area) setAreas(d.by_area.map((a) => a.area).filter((a) => a !== '—')); })
      .catch((e) => { if (live) setErr((e as Error).message); });
    return () => { live = false; };
  }, [f]);

  useEffect(() => {
    let gone = false;
    void import('leaflet').then((L) => {
      if (gone || !box.current || map.current) return;
      map.current = L.map(box.current, { scrollWheelZoom: false }).setView([30.0444, 31.2357], 10);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map.current);
      layer.current = L.layerGroup().addTo(map.current);
      setReady(true);
    });
    return () => { gone = true; map.current?.remove(); map.current = null; layer.current = null; };
  }, []);

  useEffect(() => {
    if (!ready || !g || !layer.current || !map.current) return;
    void import('leaflet').then((L) => {
      const group = layer.current!;
      group.clearLayers();
      const top = Math.max(1, ...g.demand.map((d) => d.n));
      // demand first, under the shops: a soft circle sized by bookings in the cell
      g.demand.forEach((d) => L.circle([d.lat, d.lng], { radius: 600 + 2400 * (d.n / top), color: '#2563eb', weight: 0, fillOpacity: 0.18 })
        .bindTooltip(t('{n} حجز في آخر 30 يوم', { n: n(d.n) })).addTo(group));
      const pts = g.shops.filter((s) => s.lat >= 22 && s.lat <= 32 && s.lng >= 24.5 && s.lng <= 37);
      pts.forEach((s) => L.circleMarker([s.lat, s.lng], { radius: 6, color: STATE[s.state]?.[1] ?? '#555', fillOpacity: 0.85, weight: 1 })
        .bindTooltip(`${s.name} · ${t(STATE[s.state]?.[0] ?? s.state)}`).on('click', () => detail(s.id)).addTo(group));
      if (pts.length) map.current!.fitBounds(L.latLngBounds(pts.map((s) => [s.lat, s.lng] as [number, number])).pad(0.2), { maxZoom: 14 });
    });
  }, [ready, g, t]);

  const plans = [...new Set((g?.shops ?? []).map((s) => s.plan).filter(Boolean))] as string[];
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="map" size={22} />{t('انتشار احلقلي')}</h2>
      <div className="row wrap gap-2">
        <select className="input sm" aria-label={t('الباقة')} value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>
          <option value="">{t('كل الباقات')}</option>{(plans.length ? plans : Object.keys(PLAN)).map((k) => <option key={k} value={k}>{t(PLAN[k] ?? k)}</option>)}</select>
        <select className="input sm" aria-label={t('الحالة')} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}>
          <option value="">{t('كل الحالات')}</option>{Object.entries(STATE).map(([k, [l]]) => <option key={k} value={k}>{t(l)}</option>)}</select>
        <select className="input sm" aria-label={t('المنطقة')} value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })}>
          <option value="">{t('كل المناطق')}</option>{areas.map((a) => <option key={a} value={a}>{a}</option>)}</select>
      </div>
      {err && <p className="err">{err}</p>}
      {g && <div className="kpi-grid">
        <div className="kpi"><Icon name="store" size={20} /><b className="num">{n(g.totals.shops)}</b><span>{t('محل مسجّل')}</span></div>
        <div className="kpi"><Icon name="check" size={20} /><b className="num">{n(g.totals.live)}</b><span>{t('ظاهر وبيستقبل حجوزات')}</span></div>
        <div className="kpi"><Icon name="wallet" size={20} /><b className="num">{n(g.totals.paying)}</b><span>{t('مشترك دافع')}</span></div>
        <div className="kpi"><Icon name="calendar" size={20} /><b className="num">{n(g.totals.bookings_30d)}</b><span>{t('حجز في آخر 30 يوم')}</span></div>
        <div className="kpi"><Icon name="map" size={20} /><b className="num">{n(g.listings)}</b><span>{t('محل من الخريطة (مش بيحجز)')}</span></div>
      </div>}
      <div ref={box} style={{ height: 360, borderRadius: 12, overflow: 'hidden' }} role="img" aria-label={t('خريطة المحلات')} />
      <div className="chips small">{Object.entries(STATE).map(([k, [l, c]]) => <span key={k} className="chip"><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 5, background: c }} />{t(l)}</span>)}
        <span className="chip"><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 5, background: '#2563eb', opacity: 0.4 }} />{t('طلب (حجوزات آخر 30 يوم)')}</span></div>
      {!g ? !err && <Loading /> : <>
        {g.by_area.length > 0 && <div className="table-wrap"><table>
          <thead><tr><th>{t('المنطقة')}</th><th>{t('محلات')}</th><th>{t('ظاهرة')}</th><th>{t('دافعة')}</th><th>{t('حجوزات 30 يوم')}</th><th>{t('من الخريطة')}</th></tr></thead>
          <tbody>{g.by_area.map((a) => <tr key={a.area}><td>{a.area}</td><td className="num">{n(a.shops)}</td><td className="num">{n(a.live)}</td>
            <td className="num">{n(a.paying)}</td><td className="num">{n(a.bookings_30d)}</td><td className="num">{n(a.listings)}</td></tr>)}</tbody>
        </table></div>}
        {g.uncovered.length > 0 && <div className="grid gap-1"><b className="row"><Icon name="alert" size={16} />{t('مناطق مفيهاش محل ظاهر')}</b>
          <div className="chips">{g.uncovered.map((a) => <span key={a} className="chip">{a}</span>)}</div></div>}
        {g.duplicates.length > 0 && <div className="grid gap-1"><b className="row"><Icon name="alert" size={16} />{t('محلات ممكن تكون متكررة (أقل من 60 متر)')}</b>
          {g.duplicates.map((d) => <div key={d.a.id + d.b.id} className="between small">
            <span><button type="button" className="link-btn" onClick={() => detail(d.a.id)}>{d.a.name}</button> · <button type="button" className="link-btn" onClick={() => detail(d.b.id)}>{d.b.name}</button></span>
            <span className="num muted">{n(d.m)} {t('متر')}</span></div>)}</div>}
        {g.bad_pins.length > 0 && <div className="grid gap-1"><b className="row"><Icon name="alert" size={16} />{t('موقع المحل برّه مصر')}</b>
          {g.bad_pins.map((p) => <button key={p.id} type="button" className="link-row small" onClick={() => detail(p.id)}>{p.name} <span className="muted" dir="ltr">({p.lat}, {p.lng})</span></button>)}</div>}
      </>}
    </section>
  );
}
