'use client';
import { useEffect, useState } from 'react';
import { softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';

type Window = { lead_min: number; ahead_days: number };
const LEADS = [15, 30, 60, 120, 240, 720];
const AHEAD = [1, 3, 7, 14, 30, 60];

/**
 * «الحجز بميعاد» (master plan R10.4): how soon a customer may book (15 minutes – 12 hours ahead) and how far
 * ahead (1 – 60 days). The database checks both on every booking and on the times it offers.
 */
export default function BookWindowEditor({ shopId }: { shopId: string }) {
  const t = useT();
  const [w, setW] = useState<Window | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void call<Window>('shop_book_window', { p_shop: shopId }).then(setW).catch(softFail(setW, null)); }, [shopId]);
  if (!w) return null;
  const save = async (next: Window) => {
    setBusy(true); setMsg(null);
    try { setW(await call<Window>('shop_set_book_window', { p_shop: shopId, p_lead_min: next.lead_min, p_ahead_days: next.ahead_days })); setMsg({ ok: true, t: t('اتحفظ ✓') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const lead = (m: number) => (m < 60 ? t('{n} دقيقة', { n: m }) : t('{n} ساعة', { n: m / 60 }));
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="calendar" size={22} />{t('الحجز بميعاد')}</h2>
      <label className="field"><span className="small muted">{t('أقرب ميعاد الزبون يقدر يحجزه بعد')}</span>
        <select className="input" value={w.lead_min} disabled={busy} onChange={(e) => void save({ ...w, lead_min: Number(e.target.value) })}>
          {LEADS.map((m) => <option key={m} value={m}>{lead(m)}</option>)}
        </select></label>
      <label className="field"><span className="small muted">{t('الزبون يقدر يحجز لحد')}</span>
        <select className="input" value={w.ahead_days} disabled={busy} onChange={(e) => void save({ ...w, ahead_days: Number(e.target.value) })}>
          {AHEAD.map((d) => <option key={d} value={d}>{t('{n} يوم قدّام', { n: d })}</option>)}
        </select></label>
      {msg && <p className={`small ${msg.ok ? 'muted' : 'err'}`} role="status">{msg.t}</p>}
    </section>
  );
}
