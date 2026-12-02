'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import AdminTransferReceipt from '@/components/AdminTransferReceipt';
import { flushPush } from '@/lib/push';
import { call, sbAvailable, whoami } from '@/lib/sb';
import { onlyDigits } from '@/lib/format';

type Pay = { id: string; shop: string; owner_phone: string | null; plan: string; cycle: 'month' | 'year'; egp: number;
  method: 'vodafone_cash' | 'instapay'; payer: string; ref: string | null; submitted_at: string; has_receipt: boolean };
type Targets = { vodafone?: string; instapay?: string; instapay_link?: string; name?: string };
const METHOD = { vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي' } as const;

/**
 * Admin, real database: احلقلي's payment numbers, and barbers'
 * subscription payments waiting for confirmation (check the money arrived, then confirm or reject).
 */
export default function AdminPayments() {
  const tr = useT();
  const [ok, setOk] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Pay[]>([]);
  const [t, setT] = useState<Targets>({});
  const [reason, setReason] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const me = await whoami();
      if (!me?.is_admin) { setOk(false); return; }
      setOk(true);
      const [p, tg] = await Promise.all([
        call<Pay[]>('admin_pending_payments'), call<Targets>('pay_targets'),
      ]);
      setRows(p); setT(tg);
    } catch (e) { setMsg((e as Error).message); }
  }, []);
  useEffect(() => { if (sbAvailable) void load(); }, [load]);
  if (!sbAvailable || ok !== true) return null;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); setMsg(done); await load(); } catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="card grid gap-3">
      <h2 className="h4"><Icon name="wallet" size={20} /> {tr('اشتراكات الحلاقين')}</h2>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}

      <section className="grid gap-2">
        <b>{tr('دفعات مستنية تأكيد (')}{rows.length})</b>
        {rows.length ? rows.map((r) => (
          <div key={r.id} className="card grid gap-1.5">
            <div className="between"><b>{r.shop}</b><b className="num">{r.egp.toLocaleString(uiLocale())} {tr('جنيه')}</b></div>
            <span className="small">{r.plan} · {r.cycle === 'month' ? tr('شهر') : tr('سنة')} · {tr(METHOD[r.method])}</span>
            <span className="small">{tr('حوّل من:')} <b dir="ltr">{r.payer}</b>{r.ref ? <> {tr('· رقم العملية:')} <b dir="ltr">{r.ref}</b></> : tr(' · من غير رقم عملية')}</span>
            {r.owner_phone && <a className="small underline num" dir="ltr" href={`tel:${r.owner_phone}`}>{r.owner_phone}</a>}
            <span className="muted small">{tr('اتبعت')} {new Date(r.submitted_at).toLocaleString(uiLocale(), { timeZone: 'Africa/Cairo' })}</span>
            {r.has_receipt ? <AdminTransferReceipt invoice={r.id} />
              : <span className="muted small">{tr('دفعة قديمة من غير صورة تحويل.')}</span>}
            <div className="actions two">
              <button className="btn sm ok" disabled={busy} onClick={() => run(async () => { await call('admin_confirm_payment', { p_invoice: r.id, p_ok: true }); flushPush(); }, tr('اتأكدت دفعة «{shop}» والباقة اشتغلت.', { shop: r.shop }))}>{tr('الفلوس وصلت · فعّل')}</button>
              <button className="btn sm danger" disabled={busy} onClick={() => run(async () => { await call('admin_confirm_payment', { p_invoice: r.id, p_ok: false, p_reason: reason[r.id] ?? '' }); flushPush(); }, tr('اترفضت واتبلغ صاحب المحل.'))}>{tr('ما وصلتش · ارفض')}</button>
            </div>
            <input className="input" placeholder={tr('سبب الرفض (اختياري)')} aria-label={tr('سبب الرفض (اختياري)')} value={reason[r.id] ?? ''} onChange={(e) => setReason((x) => ({ ...x, [r.id]: e.target.value }))} />
          </div>
        )) : <span className="muted small">{tr('مفيش دفعات مستنية.')}</span>}
      </section>

      <section className="grid gap-2">
        <b>{tr('أرقام الدفع اللي بتظهر للحلاقين')}</b>
        <label className="field"><span className="small muted">{tr('رقم فودافون كاش')}</span>
          <input className="input num" dir="ltr" inputMode="numeric" value={t.vodafone ?? ''} onChange={(e) => setT((x) => ({ ...x, vodafone: onlyDigits(e.target.value, 11) }))} placeholder="01xxxxxxxxx" /></label>
        <label className="field"><span className="small muted">{tr('عنوان إنستاباي (مثلاً name@instapay)')}</span>
          <input className="input" dir="ltr" value={t.instapay ?? ''} onChange={(e) => setT((x) => ({ ...x, instapay: e.target.value }))} /></label>
        <label className="field"><span className="small muted">{tr('لينك الدفع من إنستاباي (اختياري)')}</span>
          <input className="input" dir="ltr" value={t.instapay_link ?? ''} onChange={(e) => setT((x) => ({ ...x, instapay_link: e.target.value }))} placeholder="https://ipn.eg/..." /></label>
        <label className="field"><span className="small muted">{tr('الاسم اللي هيظهر للحلاق (اختياري)')}</span>
          <input className="input" value={t.name ?? ''} onChange={(e) => setT((x) => ({ ...x, name: e.target.value }))} /></label>
        <button className="btn sm" onClick={() => run(() => call('admin_set_pay_targets', { p_vodafone: t.vodafone ?? '', p_instapay: t.instapay ?? '', p_instapay_link: t.instapay_link ?? '', p_name: t.name ?? '' }), tr('اتحفظت أرقام الدفع.'))}>{tr('احفظ أرقام الدفع')}</button>
      </section>

    </div>
  );
}
