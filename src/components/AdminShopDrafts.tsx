'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { askConfirm } from '@/components/Dialogs';
import { useT } from '@/lib/prefs-context';
import { call, callOr, sb } from '@/lib/sb';
import { latinDigits } from '@/lib/format';

const MapView = dynamic(() => import('./MapView'), { ssr: false });

/* A3.5: the admin adds a shop in the barber's name. It is only a draft (customers never see it) until the barber
   signs up with that phone, proves it with the WhatsApp code and taps «ده محلي». Owner decision 2026-12-15. */
type Draft = { id: string; owner_name: string; owner_phone: string; shop_name: string; area: string; plan: string | null; note: string;
  created_at: string; by: string; state: 'open' | 'claimed' | 'cancelled'; claimed_shop_id: string | null };

const CAIRO = { lat: 30.0444, lng: 31.2357 };
type Gov = { code: string; name: string; name_en: string | null; lat: number; lng: number };
type City = { id: number; governorate: string; name: string; lat: number; lng: number };

/** «30.05, 31.23», or a Google Maps link with @lat,lng / q=lat,lng / !3dlat!4dlng. */
export function parsePlace(text: string): { lat: number; lng: number } | null {
  const s = latinDigits(text).replace(/،/g, ',').replace(/٫/g, '.');
  const m = s.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/) ?? s.match(/[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)
    ?? s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) ?? s.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export default function AdminShopDrafts({ canEdit, canPlans }: { canEdit: boolean; canPlans: boolean }) {
  const t = useT();
  const [list, setList] = useState<Draft[] | null>(null);
  const [open, setOpen] = useState(false);
  const [plans, setPlans] = useState<{ key: string; name: string }[]>([]);
  const [f, setF] = useState({ owner: '', phone: '', shop: '', area: '', place: '', plan: '', note: '', gov: '', city: '' });
  const [govs, setGovs] = useState<Gov[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [view, setView] = useState<{ lat: number; lng: number; zoom: number }>({ ...CAIRO, zoom: 11 });
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const load = useCallback(() => callOr<Draft[]>('admin_shop_drafts', {}, async () => []).then(setList).catch(() => setList([])), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!open || govs.length) return;
    void sb().from('eg_governorates').select('code, name, name_en, lat, lng').order('sort').then(({ data }) => setGovs((data ?? []) as Gov[]));
  }, [open, govs.length]);
  useEffect(() => {
    if (!f.gov) { setCities([]); return; }
    void sb().from('eg_cities').select('id, governorate, name, lat, lng').eq('governorate', f.gov).order('sort').then(({ data }) => setCities((data ?? []) as City[]));
  }, [f.gov]);
  useEffect(() => { if (open && canPlans) void call<{ key: string; name: string }[]>('admin_plans').then(setPlans).catch(() => setPlans([])); }, [open, canPlans]);
  // Build on the latest form: a second edit can arrive before the render of the first, and `f` would drop it.
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { const v = e.target.value; setF((p) => ({ ...p, [k]: v })); };
  const fromText = (v: string) => { setF((x) => ({ ...x, place: v })); const p = parsePlace(v); if (p) { setPin(p); setView({ ...p, zoom: 16 }); } };
  const pickGov = (code: string) => { setF((x) => ({ ...x, gov: code, city: '' })); const g = govs.find((x) => x.code === code); if (g) setView({ lat: g.lat, lng: g.lng, zoom: 10 }); };
  const pickCity = (id: string) => { setF((x) => ({ ...x, city: id })); const c = cities.find((x) => String(x.id) === id); if (c) setView({ lat: c.lat, lng: c.lng, zoom: 14 }); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.city) { setErr(t('اختار المحافظة والمدينة.')); return; }
    if (!pin) { setErr(t('حدد مكان المحل على الخريطة.')); return; }
    setBusy(true); setErr(''); setOk('');
    try {
      await call('admin_shop_draft_create', { p_owner_name: f.owner, p_owner_phone: latinDigits(f.phone), p_shop_name: f.shop, p_city: Number(f.city), p_area: f.area,
        p_lat: pin.lat, p_lng: pin.lng, p_plan: f.plan || null, p_note: f.note });
      setOk(t('اتسجّل «{shop}». هيظهر لـ{owner} أول ما يسجّل بنفس الرقم ويأكده.', { shop: f.shop, owner: f.owner }));
      setF({ owner: '', phone: '', shop: '', area: '', place: '', plan: '', note: '', gov: '', city: '' }); setPin(null); setOpen(false);
      await load();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  const cancel = async (d: Draft) => {
    if (!await askConfirm(t('تلغي «{shop}» اللي مستني {owner}؟', { shop: d.shop_name, owner: d.owner_name }), {
      title: t('إلغاء محل مستني صاحبه'), ok: t('الغيه'), cancel: t('رجوع'), danger: true })) return;
    try { await call('admin_shop_draft_cancel', { p_draft: d.id }); await load(); } catch (x) { setErr((x as Error).message); }
  };
  if (list === null) return null;
  const waiting = list.filter((d) => d.state === 'open');
  return (
    <section className="card grid gap-3" aria-label={t('محلات مستنية أصحابها')}>
      <div className="between wrap">
        <h2 className="h3 row"><Icon name="plus" size={22} />{t('محلات مستنية أصحابها')}</h2>
        {canEdit && <button type="button" className="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>{t('ضيف محل لحلاق')}</button>}
      </div>
      <p className="small muted">{t('المحل بيتسجل باسم الحلاق ورقمه، ومش بيظهر للزباين. أول ما الحلاق يسجّل بنفس الرقم ويأكده بالكود، بيلاقيه ويربطه بحسابه.')}</p>
      {ok && <p className="note ok" role="status"><span>{ok}</span></p>}
      {open && canEdit && (
        <form className="grid gap-2" onSubmit={(e) => void save(e)}>
          <div className="two-inputs">
            <label className="field">{t('اسم الحلاق')}<input className="input" required minLength={2} maxLength={80} value={f.owner} onChange={set('owner')} /></label>
            <label className="field">{t('موبايل الحلاق')}<input className="input" required dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" value={f.phone} onChange={set('phone')} /></label>
          </div>
          <div className="two-inputs">
            <label className="field">{t('اسم المحل')}<input className="input" required minLength={2} maxLength={80} value={f.shop} onChange={set('shop')} /></label>
            <label className="field">{t('عنوان المحل')}<input className="input" required minLength={3} maxLength={200} value={f.area} onChange={set('area')} /></label>
          </div>
          <div className="two-inputs">
            <label className="field">{t('المحافظة')}
              <select className="input" required value={f.gov} onChange={(e) => pickGov(e.target.value)}>
                <option value="">{t('اختار')}</option>
                {govs.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
              </select></label>
            <label className="field">{t('المدينة')}
              <select className="input" required disabled={!f.gov} value={f.city} onChange={(e) => pickCity(e.target.value)}>
                <option value="">{t('اختار')}</option>
                {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></label>
          </div>
          <label className="field">{t('المكان: لينك جوجل ماب أو الإحداثيات')}
            <input className="input" dir="ltr" value={f.place} placeholder="30.0444, 31.2357" onChange={(e) => fromText(e.target.value)} /></label>
          <div className="draft-map">
            <MapView label={t('حرّك الخريطة لحد ما العلامة تبقى على المحل')} height={220} fit={false} points={[]}
              center={view} onMove={(c) => setPin({ lat: c.lat, lng: c.lng })} />
            <span className="draft-pin" aria-hidden="true"><Icon name="pin" size={28} /></span>
          </div>
          <span className="small muted num" dir="ltr">{pin ? `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : t('لسه ما اتحددش مكان')}</span>
          {canPlans && plans.length > 0 && (
            <label className="field">{t('الباقة')}
              <select className="input" value={f.plan} onChange={set('plan')}>
                <option value="">{t('زي أي محل جديد')}</option>
                {plans.map((p) => <option key={p.key} value={p.key}>{t(p.name)}</option>)}
              </select></label>
          )}
          <label className="field">{t('ملاحظة للفريق')}<input className="input" maxLength={300} value={f.note} onChange={set('note')} /></label>
          {err && <p className="err" role="alert">{t(err)}</p>}
          <button className="btn" disabled={busy}>{busy ? t('لحظة...') : t('سجّل المحل')}</button>
        </form>
      )}
      {!open && err && <p className="err" role="alert">{t(err)}</p>}
      {list.length === 0 ? <span className="small muted">{t('مفيش محلات مستنية.')}</span> : (
        <div className="grid gap-2">
          <span className="small muted">{t('{n} مستني', { n: waiting.length })}</span>
          {list.map((d) => (
            <div key={d.id} className="admin-shop" data-draft={d.state}>
              <div className="between wrap">
                <b>{d.shop_name}</b>
                <span className={`pill ${d.state === 'open' ? 'warn' : d.state === 'claimed' ? 'ok' : 'busy'}`}>
                  {t(d.state === 'open' ? 'مستني الحلاق' : d.state === 'claimed' ? 'اتربط بحسابه' : 'اتلغى')}</span>
              </div>
              <span className="small muted">{d.owner_name} · <span className="num" dir="ltr">{d.owner_phone}</span>{d.area ? ` · ${d.area}` : ''}{d.plan ? ` · ${d.plan}` : ''}</span>
              {d.note && <span className="small">{d.note}</span>}
              {canEdit && d.state === 'open' && <div className="chips"><button type="button" className="chip danger" onClick={() => void cancel(d)}>{t('الغيه')}</button></div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
