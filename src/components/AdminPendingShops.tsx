'use client';
import { useT } from '@/components/PrefsProvider';
import { directionsUrl } from '@/lib/maps';
import { useCallback, useEffect, useState } from 'react';
import { call, sbAvailable, whoami } from '@/lib/sb';
import AdminReviewShop, { REVIEW_LABEL, type ReviewStatus } from '@/components/AdminReviewShop';

type Pending = { id: string; name: string; area: string; lat: number; lng: number; owner: string; phone: string; chairs: number; created_at: string; google_place_id: string | null; plan_name?: string;
  approval_status?: ReviewStatus; approval_reason?: string | null; approval_note?: string | null };

/**
 * Admin, on the real database: shops that signed up and wait for review. The team calls the owner,
 * optionally links the shop's Google place (for photo/rating), then activates it so customers see it,
 * or holds / refuses it with a reason the owner sees (R9.12). Shops the owner sent back come first.
 */
/** `home`: on the admin home it shows only when a shop is waiting (or right after one was activated). */
export default function AdminPendingShops({ home = false }: { home?: boolean }) {
  const t = useT();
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

  if (!sbAvailable || ok !== true || (home && !rows.length && !msg)) return null;

  const verify = async (r: Pending) => {
    try {
      const pid = (place[r.id] ?? '').trim();
      if (pid) await call('shop_set_place', { p_shop: r.id, p_place_id: pid });
      await call('admin_set_verified', { p_shop: r.id, p_verified: true });
      setMsg(t('اتفعّل «{name}». هيظهر للزباين القريبين.', { name: r.name }));
      await load();
    } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <div className="card grid gap-2.5">
      <h2 className="h4">{t('محلات مستنية التفعيل (')}{rows.length})</h2>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      {rows.length ? rows.map((r) => (
        <div key={r.id} className="card grid gap-1.5">
          <div className="between"><b>{t(r.name)}</b><span className="muted small">{r.plan_name ? `${r.plan_name} · ` : ""}{r.chairs} {t('كرسي')}</span></div>
          <span className="small">{r.area} · {r.owner} · <a className="underline num" dir="ltr" href={`tel:${r.phone}`}>{r.phone}</a></span>
          {r.approval_status && <span className={`pill ${r.approval_status === 'resubmitted' ? 'app' : 'warn'}`}>{t(REVIEW_LABEL[r.approval_status])}</span>}
          {r.approval_reason && <span className="small muted">{t('السبب:')} {r.approval_reason}</span>}
          {r.approval_note && <span className="small">{t('رد صاحب المحل:')} {r.approval_note}</span>}
          <a className="small underline" target="_blank" rel="noreferrer" href={directionsUrl(r.lat, r.lng) ?? '#'}>{t('شوف المكان على الخريطة')}</a>
          <input className="input" dir="ltr" placeholder={t('Google Place ID (اختياري)')} value={place[r.id] ?? r.google_place_id ?? ''}
            onChange={(e) => setPlace((x) => ({ ...x, [r.id]: e.target.value }))} aria-label="Google Place ID" />
          <button className="btn sm" onClick={() => verify(r)}>{t('كلّمت صاحب المحل · فعّله')}</button>
          {r.approval_status !== 'held' && r.approval_status !== 'refused' && <div className="chips">
            <AdminReviewShop shop={r.id} onDone={() => { setMsg(t('اتبعت السبب لصاحب «{name}».', { name: r.name })); void load(); }} onError={setMsg} />
          </div>}
        </div>
      )) : <span className="muted small">{t('مفيش محلات جديدة.')}</span>}
    </div>
  );
}
