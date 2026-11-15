'use client';
import { useCallback, useEffect, useState } from 'react';
import { call, sb, sbAvailable, whoami } from '@/lib/sb';
import { PHONE_RE } from '@/lib/format';

type Req = { id: string; listing_id: string; listing: string; kind: 'claim' | 'remove'; name: string; phone: string; note: string; created_at: string };
type Stats = { total: number; with_phone: number; manual: number; open_requests: number };

/**
 * Admin, on the real database: add a barber the team called (with their consent), and handle
 * «ده محلي» / removal requests. Every action is checked by the database (admin only).
 */
export default function AdminListings() {
  const [ok, setOk] = useState<boolean | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const me = await whoami();
      if (!me?.is_admin) { setOk(false); return; }
      setOk(true);
      const [st, rq] = await Promise.all([call<Stats>('admin_listing_stats'), call<Req[]>('admin_listing_requests')]);
      setStats(st); setReqs(rq);
    } catch (e) { setMsg((e as Error).message); setOk(false); }
  }, []);
  useEffect(() => { if (sbAvailable) void load(); }, [load]);

  if (!sbAvailable) return null;
  if (ok === false) {
    return <div className="card"><h2 className="h4">الحلاقين على الخريطة</h2><p className="muted small">ادخل بحساب الإدارة الحقيقي عشان تضيف حلاقين.</p></div>;
  }
  if (ok === null) return <div className="card muted">بنحمّل...</div>;

  const act = async (r: Req, hide: boolean) => {
    try { await call('admin_listing', { p_listing: r.listing_id, p_hidden: hide }); setMsg(hide ? `اتشال «${r.listing}» من القائمة.` : 'اتقفل الطلب.'); await load(); }
    catch (e) { setMsg((e as Error).message); }
  };

  return (
    <>
      <div className="card grid gap-2">
        <h2 className="h4">الحلاقين على الخريطة</h2>
        {stats && (
          <div className="kpis" style={{ paddingBottom: 0 }}>
            <div><span>محل ظاهر</span><b className="num">{stats.total}</b></div>
            <div><span>ليهم رقم</span><b className="num">{stats.with_phone}</b></div>
            <div><span>ضافهم الفريق</span><b className="num">{stats.manual}</b></div>
            <div><span>طلبات مستنية</span><b className="num">{stats.open_requests}</b></div>
          </div>
        )}
        {msg && <p className="note" role="status"><span>{msg}</span></p>}
      </div>
      <AddBarber onAdded={(name) => { setMsg(`اتضاف «${name}».`); void load(); }} />
      <div className="card grid gap-2">
        <h2 className="h4">طلبات «ده محلي» والمسح</h2>
        {reqs.length ? reqs.map((r) => (
          <div key={r.id} className="confirm-row">
            <div><b>{r.listing}</b> <span className={`pill ${r.kind === 'remove' ? 'busy' : 'app'}`}>{r.kind === 'remove' ? 'عايز يتشال' : 'ده محلي'}</span></div>
            <span className="small">{r.name} · <a className="num underline" dir="ltr" href={`tel:${r.phone}`}>{r.phone}</a>{r.note ? ` · ${r.note}` : ''}</span>
            <span className="muted small">كلّمه واتأكد إنه صاحب المحل قبل أي تغيير.</span>
            <div className="row">
              {r.kind === 'remove' && <button className="btn sm danger" onClick={() => act(r, true)}>اتأكدت، شيل المحل</button>}
              <button className="btn sm ghost" onClick={() => act(r, false)}>{r.kind === 'claim' ? 'اتكلمنا، اقفل الطلب' : 'سيبه، اقفل الطلب'}</button>
            </div>
          </div>
        )) : <span className="muted small">مفيش طلبات دلوقتي.</span>}
      </div>
      <button className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => sb().auth.signOut().then(() => location.assign('/admin/login'))}>خروج من حساب الإدارة</button>
    </>
  );
}

function AddBarber({ onAdded }: { onAdded: (name: string) => void }) {
  const [f, setF] = useState({ name: '', phone: '', whatsapp: '', address: '', hours: '', loc: '' });
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  // Accepts "30.05, 31.24" or a Google Maps link with @lat,lng or ?q=lat,lng
  const parseLoc = (v: string) => {
    const m = v.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
    return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
  };
  const here = () => navigator.geolocation?.getCurrentPosition((p) => setF((x) => ({ ...x, loc: `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}` })));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const loc = parseLoc(f.loc);
    if (f.name.trim().length < 2) return setErr('اكتب اسم المحل.');
    if (!/^(01[0125]\d{8}|0[2-9]\d{7,8})$/.test(f.phone)) return setErr('رقم التليفون مش مظبوط.');
    if (f.whatsapp && !PHONE_RE.test(f.whatsapp)) return setErr('رقم الواتساب لازم يكون موبايل.');
    if (!loc) return setErr('حط مكان المحل: إحداثيات أو لينك من خرائط جوجل.');
    if (!consent) return setErr('لازم الحلاق يوافق إن محله يظهر على احلقلي.');
    setBusy(true);
    try {
      await call('admin_add_listing', {
        p_name: f.name, p_lat: loc.lat, p_lng: loc.lng, p_phone: f.phone, p_whatsapp: f.whatsapp || null,
        p_address: f.address, p_hours: f.hours, p_consent: consent,
      });
      onAdded(f.name);
      setF({ name: '', phone: '', whatsapp: '', address: '', hours: '', loc: '' }); setConsent(false);
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <form className="card grid gap-2.5" onSubmit={submit} noValidate>
      <h2 className="h4">ضيف حلاق</h2>
      <span className="muted small">كلّم الحلاق الأول واستأذنه. هيظهر للزباين بزرار «اتصل» لحد ما يسجّل محله بنفسه.</span>
      <input className="input" placeholder="اسم المحل" value={f.name} onChange={set('name')} aria-label="اسم المحل" />
      <div className="row">
        <input className="input num" dir="ltr" inputMode="numeric" placeholder="رقم التليفون" value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: e.target.value.replace(/\D/g, '').slice(0, 11) }))} aria-label="رقم التليفون" />
        <input className="input num" dir="ltr" inputMode="numeric" placeholder="واتساب (اختياري)" value={f.whatsapp} onChange={(e) => setF((x) => ({ ...x, whatsapp: e.target.value.replace(/\D/g, '').slice(0, 11) }))} aria-label="رقم الواتساب" />
      </div>
      <input className="input" placeholder="العنوان (الشارع والمنطقة)" value={f.address} onChange={set('address')} aria-label="العنوان" />
      <input className="input" placeholder="المواعيد (مثلًا: 12 ظ – 12 بالليل)" value={f.hours} onChange={set('hours')} aria-label="المواعيد" />
      <div className="row">
        <input className="input num" dir="ltr" placeholder="30.0444, 31.2357 أو لينك خرائط جوجل" value={f.loc} onChange={set('loc')} aria-label="مكان المحل" />
        <button type="button" className="btn sm ghost" style={{ flex: 'none' }} onClick={here}>أنا في المحل</button>
      </div>
      <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>الحلاق وافق إن محله ورقمه يظهروا على احلقلي</span></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn" type="submit" disabled={busy}>{busy ? 'بنضيف...' : 'ضيف الحلاق'}</button>
    </form>
  );
}
