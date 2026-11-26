'use client';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { onlyDigits } from '@/lib/format';

type Coupon = { code: string; pct: number; active: boolean; max_uses: number | null; expires_at: string | null; note: string; uses: number };
const n = (x: number) => x.toLocaleString('ar-EG');
const day = (iso: string) => new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' });

/**
 * «كوبونات الاشتراك»: codes the barber types when subscribing, e.g. MH50 = 50% off, MH100 = free.
 * Only the admin makes and stops them; the database counts the uses from the orders.
 */
export default function AdminCoupons() {
  const [list, setList] = useState<Coupon[] | null>(null);
  const [f, setF] = useState({ code: '', pct: '', max: '', until: '', note: '' });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => call<Coupon[]>('admin_coupons').then(setList).catch((e) => setMsg({ ok: false, t: (e as Error).message })), []);
  useEffect(() => { void load(); }, [load]);

  const save = async (c: { code: string; pct: number; active: boolean; max: number | null; until: string | null; note: string }) => {
    setBusy(true); setMsg(null);
    try {
      await call('admin_coupon_save', { p_code: c.code, p_pct: c.pct, p_active: c.active, p_max_uses: c.max, p_expires_at: c.until, p_note: c.note });
      await load(); return true;
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); return false; }
    finally { setBusy(false); }
  };
  const add = async () => {
    const ok = await save({ code: f.code, pct: Number(f.pct), active: true, max: f.max ? Number(f.max) : null,
      until: f.until ? new Date(`${f.until}T23:59:59+02:00`).toISOString() : null, note: f.note });
    if (ok) { setF({ code: '', pct: '', max: '', until: '', note: '' }); setMsg({ ok: true, t: 'اتحفظ الكوبون.' }); }
  };

  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="gift" size={22} />كوبونات الاشتراك</h2>
      <span className="muted small">الحلاق بيكتب الكود وهو بيشترك وياخد الخصم. ١٠٠٪ = الباقة بتشتغل ببلاش من غير دفع.</span>
      <div className="grid gap-2">
        <div className="row flex-wrap">
          <input className="input" dir="ltr" style={{ flex: '2 1 140px', textTransform: 'uppercase' }} placeholder="MH50" maxLength={20} aria-label="الكود"
            value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() })} />
          <label className="row small" style={{ flex: '1 1 110px' }}>
            <input className="input num" dir="ltr" inputMode="numeric" placeholder="50" aria-label="نسبة الخصم" value={f.pct}
              onChange={(e) => setF({ ...f, pct: onlyDigits(e.target.value, 3) })} />٪</label>
        </div>
        <div className="row flex-wrap">
          <input className="input num" dir="ltr" inputMode="numeric" style={{ flex: '1 1 120px' }} placeholder="عدد المرات (فاضي = مفتوح)" aria-label="عدد مرات الاستخدام"
            value={f.max} onChange={(e) => setF({ ...f, max: onlyDigits(e.target.value, 6) })} />
          <label className="row small" style={{ flex: '1 1 160px' }}>لحد<input className="input" type="date" dir="ltr" aria-label="آخر يوم" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} /></label>
        </div>
        <input className="input" placeholder="ملاحظة (مثلًا: لحلاقين المعادي)" maxLength={80} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <button className="btn" disabled={busy || f.code.length < 3 || !Number(f.pct)} onClick={add}><Icon name="plus" size={18} />ضيف الكوبون</button>
      </div>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
      {list === null ? <div className="empty">بنحمّل...</div> : list.length === 0 ? <span className="muted small">مفيش كوبونات لسه.</span> : list.map((c) => (
        <div key={c.code} className="qitem">
          <div className="qmain">
            <b dir="ltr">{c.code}</b> · خصم <span className="num">{n(c.pct)}٪</span>
            <span className="muted small"> · اتستخدم {n(c.uses)}{c.max_uses ? ` من ${n(c.max_uses)}` : ''}{c.expires_at ? ` · لحد ${day(c.expires_at)}` : ''}{c.note ? ` · ${c.note}` : ''}</span>
          </div>
          <button className={`btn sm ${c.active ? 'ghost' : ''}`} disabled={busy}
            onClick={() => save({ code: c.code, pct: c.pct, active: !c.active, max: c.max_uses, until: c.expires_at, note: c.note })}>
            {c.active ? 'وقّفه' : 'شغّله'}</button>
        </div>
      ))}
    </section>
  );
}
