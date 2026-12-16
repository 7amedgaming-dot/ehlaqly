'use client';
import { useT } from '@/lib/prefs-context';
import { Loading, softFail } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import AdminTransferReceipt from '@/components/AdminTransferReceipt';
import { call } from '@/lib/sb';
import { latinDigits } from '@/lib/format';
import { useAdmin, n, day } from './shared';
import { askConfirm } from '@/components/Dialogs';
import { cairoToday } from '@/lib/admin-period';

/* ============================================================ payment history */
type Pay = { id: string; shop: string; plan: string; kind?: string; cycle: string; egp: number; method: string; status: string; payer: string | null; ref: string | null; reason: string | null; at: string; has_receipt: boolean;
  number: number | null; refunded: number; reviewer?: string | null; same_ref_other?: boolean; resubmit_reason?: string | null; submitted_at?: string | null };

const PAY_STATES = [['', 'الكل'], ['waiting', 'مستنية مراجعة'], ['proof_needed', 'مطلوب إثبات جديد'], ['paid', 'اتأكدت'], ['failed', 'اترفضت'], ['void', 'اتلغت']] as const;

const PAY_PILL: Record<string, string> = { paid: 'ok', waiting: 'warn', proof_needed: 'warn', failed: 'busy', void: 'busy' };

/** The payments review centre (Admin 2.0 §13): every Vodafone Cash / InstaPay payment, by status, dates and search, with CSV export. */
export function AdminPaymentHistory({ monthPaid = false, paidFrom = '', paidTo = '' }: { monthPaid?: boolean; paidFrom?: string; paidTo?: string }) {
  const t = useT();
  const ok = useAdmin();
  const [list, setList] = useState<Pay[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [status, setStatus] = useState(monthPaid || paidFrom || paidTo ? 'paid' : '');
  const [from, setFrom] = useState(() => monthPaid ? cairoToday().slice(0, 8) + '01' : paidFrom);
  const [to, setTo] = useState(() => monthPaid ? cairoToday() : paidTo);
  const [q, setQ] = useState('');
  const [refunding, setRefunding] = useState<string | null>(null);
  const load = useCallback(() => {
    void call<{ counts: Record<string, number>; items: Pay[] }>('admin_payments_search', { p_status: status || null, p_from: from || null, p_to: to || null, p_q: q.trim() || null, p_limit: 300 })
      .then((r) => { setList(r.items); setCounts(r.counts); }).catch(softFail(setList, []));
  }, [status, from, to, q]);
  useEffect(() => { if (!ok) return; const h = setTimeout(load, 300); return () => clearTimeout(h); }, [ok, load]);
  if (!ok) return null;
  const label = (k: string) => t(PAY_STATES.find(([v]) => v === k)?.[1] ?? k);
  const total = Object.values(counts).reduce((x, y) => x + y, 0);
  const exportCsv = () => {
    // shop names and references are typed by users: a leading = + - @ would run as a spreadsheet formula
    const cell = (v: unknown) => { const x = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(x) ? `'${x}` : x).replace(/"/g, '""')}"`; };
    const rows = [['number', 'shop', 'plan', 'cycle', 'egp', 'method', 'status', 'payer', 'reference', 'reason', 'reviewer', 'refunded', 'date'],
      ...(list ?? []).map((p) => [p.number, p.shop, p.plan, p.cycle, p.egp, p.method, p.status, p.payer, p.ref, p.reason, p.reviewer, p.refunded, p.at])];
    const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `ehlaqly-payments-${new Date().toISOString().slice(0, 10)}.csv`; link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="card grid gap-2">
      <h2 className="h3 between"><span className="row"><Icon name="receipt" size={22} />{t('مركز المدفوعات')}</span>
        {!!list?.length && <button type="button" className="btn sm ghost" onClick={exportCsv}><Icon name="download" size={16} />{t('صدّر CSV')}</button>}</h2>
      <div className="chips" role="group" aria-label={t('حالة الدفعة')}>
        {PAY_STATES.map(([k, l]) => <button key={k} type="button" className={`chip${status === k ? ' on' : ''}`} aria-pressed={status === k} onClick={() => setStatus(k)}>
          {t(l)} <span className="num">({n(k ? counts[k] ?? 0 : total)})</span></button>)}
      </div>
      <div className="row wrap gap-2">
        <input className="input sm" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('محل، رقم المحوّل، رقم العملية أو الفاتورة')} aria-label={t('دوّر في المدفوعات')} />
        <label className="row small">{t('من')}<input className="input sm" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="row small">{t('لحد')}<input className="input sm" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {!list ? <Loading /> : !list.length && <span className="muted small">{t('مفيش مدفوعات بالشروط دي.')}</span>}
      {list?.map((p) => (
        <div key={p.id} className="grid gap-1.5">
          <div className="qitem">
            <span className={`pill ${PAY_PILL[p.status] ?? 'warn'}`}>{label(p.status)}</span>
            <div className="qmain"><b>{p.shop} · {n(p.egp)} {t('ج')}{p.number ? ` · #${p.number}` : ''}</b>{p.plan}{p.kind === 'quota_addon' ? '' : ` · ${p.cycle === 'year' ? t('سنة') : t('شهر')}`} · {p.method === 'cash' ? t('كاش') : p.method === 'bank' ? t('تحويل بنكي') : p.method === 'instapay' ? t('إنستاباي') : t('فودافون كاش')}{p.payer ? t(' · من {payer}', { payer: p.payer }) : ''}{p.ref ? ` · ${p.ref}` : ''}{p.reason ? ` · ${p.reason}` : ''}{p.resubmit_reason ? ` · ${p.resubmit_reason}` : ''}
              {p.reviewer && <span className="small muted"> · {t('راجعها {name}', { name: p.reviewer })}</span>}
              {p.refunded > 0 && <span className="small"> · {t('اترجع {n} ج', { n: n(p.refunded) })}</span>}
              {p.same_ref_other && <span className="small err"> · {t('نفس رقم العملية متسجّل على طلب تاني')}</span>}
              {p.has_receipt && <AdminTransferReceipt invoice={p.id} />}</div>
            <span className="small muted">{day(p.at)}</span>
          </div>
          {p.status === 'paid' && (
            <div className="row gap-2">
              <a className="btn sm ghost" href={`/barber/plan-invoice/${p.id}`} target="_blank" rel="noopener"><Icon name="receipt" size={16} />{t('الفاتورة')}</a>
              {p.refunded < p.egp && refunding !== p.id && <button className="btn sm ghost" onClick={() => setRefunding(p.id)}>{t('سجّل استرداد')}</button>}
            </div>
          )}
          {refunding === p.id && <RefundForm pay={p} onDone={() => { setRefunding(null); load(); }} />}
        </div>
      ))}
    </section>
  );
}

/** Logs money احلقلي already sent back by hand (R19.11). The database caps it at what is left on the invoice. */
function RefundForm({ pay, onDone }: { pay: Pay; onDone: () => void }) {
  const t = useT();
  const left = pay.egp - pay.refunded;
  const [egp, setEgp] = useState(String(left));
  const [method, setMethod] = useState('vodafone_cash');
  const [ref, setRef] = useState('');
  const [reason, setReason] = useState('');
  const [stop, setStop] = useState<boolean | null>(null);   // a full refund: the admin must choose, nothing is preset
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = Number(latinDigits(egp)) || 0;
  const isFull = amount === left;
  const addon = pay.kind === 'quota_addon';   // «stop» takes the extra bookings back; the plan is never touched
  const save = async () => {
    if (isFull && stop === null) { setErr(addon ? t('اختار الحجوزات الإضافية تفضل ولا تتشال.') : t('اختار الاشتراك يكمل ولا يقف.')); return; }
    if (!await askConfirm(t('تسجّل استرداد {egp} جنيه لـ«{shop}»؟ ده بيتسجل في الحسابات ومش بيتلغي.', { egp: n(amount), shop: pay.shop })
      + (isFull && stop ? ` ${addon ? t('والحجوزات الإضافية هتتشال من رصيد المحل دلوقتي.') : t('واشتراك المحل هيقف دلوقتي. الحجوزات المقبولة هتكمل.')}` : ''),
      { title: t('سجّل الاسترداد'), ok: t('سجّل الاسترداد'), cancel: t('إلغاء') })) return;
    setBusy(true); setErr(null);
    try {
      await call('admin_refund_payment', { p_invoice: pay.id, p_egp: amount, p_method: method, p_ref: ref, p_reason: reason, p_stop: isFull && !!stop });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="card grid gap-2">
      <span className="small">{t('سجّل فلوس رجعت لصاحب المحل بالفعل. الاسترداد مبيتعدلش بعد ما يتسجل.')}</span>
      <label className="field"><span className="small muted">{t('المبلغ (فاضل {n} ج)', { n: n(left) })}</span>
        <input className="input num" dir="ltr" inputMode="numeric" value={egp} onChange={(e) => setEgp(e.target.value)} /></label>
      <label className="field"><span className="small muted">{t('رجعت إزاي')}</span>
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="vodafone_cash">{t('فودافون كاش')}</option>
          <option value="instapay">{t('إنستاباي')}</option>
          <option value="bank">{t('تحويل بنكي')}</option>
          <option value="cash">{t('كاش')}</option>
        </select></label>
      <label className="field"><span className="small muted">{t('رقم العملية (اختياري)')}</span>
        <input className="input" dir="ltr" value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} /></label>
      <label className="field"><span className="small muted">{t('السبب')}</span>
        <input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></label>
      {isFull && <fieldset className="grid gap-1">
        <legend className="small muted">{addon ? t('المبلغ كله راجع. الحجوزات الإضافية يحصل فيها إيه؟') : t('المبلغ كله راجع. الاشتراك يحصل فيه إيه؟')}</legend>
        <label className="row"><input type="radio" name={`stop-${pay.id}`} checked={stop === false} onChange={() => setStop(false)} />{addon ? t('تفضل لحد نهاية الدورة') : t('يكمل لآخر المدة')}</label>
        <label className="row"><input type="radio" name={`stop-${pay.id}`} checked={stop === true} onChange={() => setStop(true)} />{addon ? t('تتشال دلوقتي') : t('يقف دلوقتي')}</label>
      </fieldset>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two">
        <button className="btn sm danger" disabled={busy} onClick={() => void save()}>{busy ? t('لحظة...') : t('سجّل الاسترداد')}</button>
        <button className="btn sm ghost" disabled={busy} onClick={onDone}>{t('رجوع')}</button>
      </div>
    </div>
  );
}
