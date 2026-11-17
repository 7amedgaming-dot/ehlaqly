'use client';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, sbAvailable, whoami } from '@/lib/sb';

type Pay = { id: string; shop: string; owner_phone: string | null; plan: string; cycle: 'month' | 'year'; egp: number;
  method: 'vodafone_cash' | 'instapay'; payer: string; ref: string | null; submitted_at: string };
type Targets = { vodafone?: string; instapay?: string; instapay_link?: string; name?: string };
const METHOD = { vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي' } as const;

/**
 * Admin, real database: احلقلي's payment numbers, the dollar rate for plan prices, and barbers'
 * subscription payments waiting for confirmation (check the money arrived, then confirm or reject).
 */
export default function AdminPayments() {
  const [ok, setOk] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Pay[]>([]);
  const [t, setT] = useState<Targets>({});
  const [rate, setRate] = useState('');
  const [reason, setReason] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const me = await whoami();
      if (!me?.is_admin) { setOk(false); return; }
      setOk(true);
      const [p, tg, q] = await Promise.all([
        call<Pay[]>('admin_pending_payments'), call<Targets>('pay_targets'),
        call<{ egp_per_usd: number | string | null }>('plan_quote', { p_plan: 'start', p_cycle: 'month' }),
      ]);
      setRows(p); setT(tg); setRate(q.egp_per_usd != null ? String(q.egp_per_usd) : '');
    } catch (e) { setMsg((e as Error).message); }
  }, []);
  useEffect(() => { if (sbAvailable) void load(); }, [load]);
  if (!sbAvailable || ok !== true) return null;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); setMsg(done); await load(); } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <div className="card grid gap-3">
      <h2 className="h4"><Icon name="wallet" size={20} /> اشتراكات الحلاقين</h2>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}

      <section className="grid gap-2">
        <b>دفعات مستنية تأكيد ({rows.length})</b>
        {rows.length ? rows.map((r) => (
          <div key={r.id} className="card grid gap-1.5">
            <div className="between"><b>{r.shop}</b><b className="num">{r.egp.toLocaleString('ar-EG')} جنيه</b></div>
            <span className="small">{r.plan} · {r.cycle === 'month' ? 'شهر' : 'سنة'} · {METHOD[r.method]}</span>
            <span className="small">حوّل من: <b dir="ltr">{r.payer}</b>{r.ref ? <> · رقم العملية: <b dir="ltr">{r.ref}</b></> : ' · من غير رقم عملية'}</span>
            {r.owner_phone && <a className="small underline num" dir="ltr" href={`tel:${r.owner_phone}`}>{r.owner_phone}</a>}
            <span className="muted small">اتبعت {new Date(r.submitted_at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })}</span>
            <div className="actions two">
              <button className="btn sm ok" onClick={() => run(() => call('admin_confirm_payment', { p_invoice: r.id, p_ok: true }), `اتأكدت دفعة «${r.shop}» والباقة اشتغلت.`)}>الفلوس وصلت · فعّل</button>
              <button className="btn sm danger" onClick={() => run(() => call('admin_confirm_payment', { p_invoice: r.id, p_ok: false, p_reason: reason[r.id] ?? '' }), 'اترفضت واتبلغ صاحب المحل.')}>ما وصلتش · ارفض</button>
            </div>
            <input className="input" placeholder="سبب الرفض (اختياري)" value={reason[r.id] ?? ''} onChange={(e) => setReason((x) => ({ ...x, [r.id]: e.target.value }))} />
          </div>
        )) : <span className="muted small">مفيش دفعات مستنية.</span>}
      </section>

      <section className="grid gap-2">
        <b>أرقام الدفع اللي بتظهر للحلاقين</b>
        <label className="field"><span className="small muted">رقم فودافون كاش</span>
          <input className="input num" dir="ltr" inputMode="numeric" value={t.vodafone ?? ''} onChange={(e) => setT((x) => ({ ...x, vodafone: e.target.value.replace(/\D/g, '').slice(0, 11) }))} placeholder="01xxxxxxxxx" /></label>
        <label className="field"><span className="small muted">عنوان إنستاباي (مثلاً name@instapay)</span>
          <input className="input" dir="ltr" value={t.instapay ?? ''} onChange={(e) => setT((x) => ({ ...x, instapay: e.target.value }))} /></label>
        <label className="field"><span className="small muted">لينك الدفع من إنستاباي (اختياري)</span>
          <input className="input" dir="ltr" value={t.instapay_link ?? ''} onChange={(e) => setT((x) => ({ ...x, instapay_link: e.target.value }))} placeholder="https://ipn.eg/..." /></label>
        <label className="field"><span className="small muted">الاسم اللي هيظهر للحلاق (اختياري)</span>
          <input className="input" value={t.name ?? ''} onChange={(e) => setT((x) => ({ ...x, name: e.target.value }))} /></label>
        <button className="btn sm" onClick={() => run(() => call('admin_set_pay_targets', { p_vodafone: t.vodafone ?? '', p_instapay: t.instapay ?? '', p_instapay_link: t.instapay_link ?? '', p_name: t.name ?? '' }), 'اتحفظت أرقام الدفع.')}>احفظ أرقام الدفع</button>
      </section>

      <section className="grid gap-2">
        <b>سعر الدولار (أسعار الباقات بالدولار وبتتحول جنيه)</b>
        <div className="row"><input className="input num" dir="ltr" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))} placeholder="مثلاً 50" />
          <button className="btn sm" onClick={() => run(() => call('admin_set_fx', { p_rate: Number(rate) }), 'اتحفظ سعر الدولار. الأسعار الجديدة بتستخدمه.')}>احفظ</button></div>
        <span className="muted small">الأسعار: محل بسيط 10$، محل بسيستم 20$، محل كبير 100$ في الشهر. أول شهر ببلاش، وأول شهر مدفوع بنص السعر.</span>
      </section>
    </div>
  );
}
