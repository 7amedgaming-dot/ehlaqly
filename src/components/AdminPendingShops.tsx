'use client';
import { useCallback, useEffect, useState } from 'react';
import { call, sbAvailable, whoami } from '@/lib/sb';

type Pending = { id: string; name: string; area: string; lat: number; lng: number; owner: string; phone: string; chairs: number; created_at: string; google_place_id: string | null; plan_name?: string };

/**
 * Admin, on the real database: shops that signed up and wait for review. The team calls the owner,
 * optionally links the shop's Google place (for photo/rating), then activates it so customers see it.
 */
export default function AdminPendingShops() {
  const [ok, setOk] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Pending[]>([]);
  const [place, setPlace] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const me = await whoami();
      if (!me?.is_admin) { setOk(false); return; }
      setOk(true);
      setRows(await call<Pending[]>('admin_pending_shops'));
    } catch (e) { setMsg((e as Error).message); setOk(false); }
  }, []);
  useEffect(() => { if (sbAvailable) void load(); }, [load]);

  if (!sbAvailable || ok !== true) return null;

  const verify = async (r: Pending) => {
    try {
      const pid = (place[r.id] ?? '').trim();
      if (pid) await call('shop_set_place', { p_shop: r.id, p_place_id: pid });
      await call('admin_set_verified', { p_shop: r.id, p_verified: true });
      setMsg(`اتفعّل «${r.name}». هيظهر للزباين القريبين.`);
      await load();
    } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <div className="card grid gap-2.5">
      <h2 className="h4">محلات مستنية التفعيل ({rows.length})</h2>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      {rows.length ? rows.map((r) => (
        <div key={r.id} className="card grid gap-1.5">
          <div className="between"><b>{r.name}</b><span className="muted small">{r.plan_name ? `${r.plan_name} · ` : ""}{r.chairs} كرسي</span></div>
          <span className="small">{r.area} · {r.owner} · <a className="underline num" dir="ltr" href={`tel:${r.phone}`}>{r.phone}</a></span>
          <a className="small underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${r.lat},${r.lng}`}>شوف المكان على الخريطة</a>
          <input className="input" dir="ltr" placeholder="Google Place ID (اختياري)" value={place[r.id] ?? r.google_place_id ?? ''}
            onChange={(e) => setPlace((x) => ({ ...x, [r.id]: e.target.value }))} aria-label="Google Place ID" />
          <button className="btn sm" onClick={() => verify(r)}>كلّمت صاحب المحل · فعّله</button>
        </div>
      )) : <span className="muted small">مفيش محلات جديدة.</span>}
    </div>
  );
}
