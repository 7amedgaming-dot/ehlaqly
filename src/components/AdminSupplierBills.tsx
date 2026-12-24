'use client';
import { useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { CAT, validExpense } from '@/components/AdminFixedExpenses';
import { askText } from '@/components/Dialogs';
import { treasuryName, type Ledger } from '@/components/AdminTreasuries';
import type { Supplier } from '@/components/AdminSuppliers';
import { latinDigits } from '@/lib/format';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';

type Bill = { id: string; supplier: string; ref: string; category: string; note: string; amount: number; paid: number; left: number; due: string;
  status: 'open' | 'overdue' | 'paid' | 'void'; void_reason: string | null; payments: { id: string; day: string; amount: number }[] };
export type SupplierBills = { owed: number; overdue: number; overdue_count: number;
  suppliers: { id: string; name: string; owed: number; overdue: number }[]; bills: Bill[] };

const STATUS: Record<Bill['status'], { label: string; tone: string }> = {
  open: { label: 'مستحقة', tone: 'busy' }, overdue: { label: 'متأخرة', tone: 'warn' }, paid: { label: 'مدفوعة', tone: 'ok' }, void: { label: 'ملغية', tone: 'off' },
};
const n = (x: number | string) => Number(x).toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
const money = (value: string) => latinDigits(value).replace(/٫/g, '.');
const EMPTY = { supplier: '', amount: '', category: 'hosting', due: '', ref: '', note: '' };

/** What the platform owes its suppliers. A bill is not an expense: each payment on it is recorded as one, on the day it is paid. */
export default function AdminSupplierBills({ data, suppliers, treasuries, onChange }: {
  data: SupplierBills; suppliers: Supplier[]; treasuries: NonNullable<Ledger['treasuries']>; onChange: () => void;
}) {
  const t = useT();
  const [f, setF] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const [pay, setPay] = useState<{ id: string; amount: string; treasury: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // one request id per draft: a retry after a lost reply never makes a second bill or a second payment
  const request = useRef<{ key: string; id: string } | null>(null);
  const requestFor = (key: string) => {
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    return request.current.id;
  };
  const run = async (job: () => Promise<unknown>, done: string) => {
    if (busyRef.current) return false;
    busyRef.current = true; setBusy(true); setErr(null); setNote(null);
    try { await job(); request.current = null; setNote(done); return true; }
    catch (e) { setErr((e as Error).message); return false; }
    finally { busyRef.current = false; setBusy(false); onChange(); }   // after an error too: a payment whose reply was lost shows up
  };
  const active = suppliers.filter((s) => s.active);
  const add = async () => {
    if (await run(() => call('admin_supplier_bill_add', { p_supplier: f.supplier, p_amount: Number(f.amount), p_category: f.category, p_due: f.due,
      p_request: requestFor(JSON.stringify(f)), p_ref: f.ref.trim(), p_note: f.note.trim() }), t('الفاتورة اتسجلت. مش هتتحسب مصروف غير لما تتدفع.'))) { setF(EMPTY); setOpen(false); }
  };
  const payIt = async () => {
    if (!pay) return;
    if (await run(() => call('admin_supplier_bill_pay', { p_id: pay.id, p_amount: Number(pay.amount), p_request: requestFor(JSON.stringify(pay)),
      ...(pay.treasury ? { p_treasury: pay.treasury } : {}) }), t('الدفعة اتسجلت في المصاريف والخزنة.'))) setPay(null);
  };
  const voidIt = async (b: Bill) => {
    const reason = await askText(t('ليه هتلغي الفاتورة دي؟ السبب بيتسجل في السجل.'), { ok: t('الغي الفاتورة'), required: true });
    if (reason !== null) await run(() => call('admin_supplier_bill_void', { p_id: b.id, p_reason: reason }), t('الفاتورة اتلغت.'));
  };
  const usable = treasuries.filter((x) => x.active && x.kind !== 'unassigned' && x.kind !== 'paymob_clearing');
  return (
    <div className="grid gap-3">
      <div className="between">
        <b className="row"><Icon name="receipt" size={18} />{t('فواتير الموردين')}</b>
        {active.length > 0 && <button type="button" className="btn sm ghost" disabled={busy} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? 'x' : 'plus'} size={16} />{open ? t('اقفل') : t('فاتورة جديدة')}</button>}
      </div>
      <p className="small muted">{t('الفاتورة لوحدها مش مصروف. كل دفعة بتتسجل مصروف يوم ما تدفعها.')}</p>
      <div className="kpi-grid">
        <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(data.owed)}</b><span>{t('جنيه عليك للموردين')}</span></div>
        <div className={`kpi${data.overdue_count ? ' warn' : ''}`}><Icon name="clock" size={20} /><b className="num">{n(data.overdue)}</b><span>{t('جنيه متأخر ({v0} فاتورة)', { v0: n(data.overdue_count) })}</span></div>
      </div>
      {data.suppliers.length > 0 && <div className="grid gap-1" role="group" aria-label={t('اللي عليك لكل مورد')}><b>{t('اللي عليك لكل مورد')}</b>
        {data.suppliers.map((s) => <div key={s.id} className="between small"><span>{s.name}{Number(s.overdue) > 0 ? ` · ${t('متأخر {v0} ج', { v0: n(s.overdue) })}` : ''}</span><b className="num">{t('{v0} ج', { v0: n(s.owed) })}</b></div>)}
      </div>}
      {open && <div className="grid gap-2" role="group" aria-label={t('بيانات الفاتورة')}>
        <select className="input" disabled={busy} value={f.supplier} aria-label={t('مورد الفاتورة')} onChange={(e) => setF({ ...f, supplier: e.target.value })}>
          <option value="">{t('اختار المورد')}</option>
          {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div className="chips">{Object.entries(CAT).map(([k, v]) => <button key={k} type="button" className={`chip${f.category === k ? ' on' : ''}`} disabled={busy} aria-pressed={f.category === k} onClick={() => setF({ ...f, category: k })}>{t(v)}</button>)}</div>
        <div className="two-inputs">
          <input className="input num" dir="ltr" inputMode="decimal" maxLength={16} disabled={busy} value={f.amount} placeholder={t('مبلغ الفاتورة بالجنيه')} aria-label={t('مبلغ الفاتورة بالجنيه')} onChange={(e) => setF({ ...f, amount: money(e.target.value) })} />
          <input className="input" maxLength={60} disabled={busy} value={f.ref} placeholder={t('رقم الفاتورة (اختياري)')} aria-label={t('رقم الفاتورة (اختياري)')} onChange={(e) => setF({ ...f, ref: e.target.value })} />
        </div>
        <label className="field"><span className="small muted">{t('ميعاد الاستحقاق')}</span>
          <input className="input" type="date" dir="ltr" disabled={busy} value={f.due} aria-label={t('ميعاد الاستحقاق')} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
        <input className="input" maxLength={160} disabled={busy} value={f.note} placeholder={t('ملاحظة (اختياري)')} aria-label={t('ملاحظة (اختياري)')} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <button type="button" className="btn sm" disabled={busy || !f.supplier || !f.due || !validExpense(f.amount)} onClick={() => void add()}>{busy ? t('جاري الحفظ...') : t('سجّل الفاتورة')}</button>
      </div>}
      {err && <p className="err" role="alert">{err}</p>}
      {note && <p className="note ok" role="status">{note}</p>}
      {data.bills.length === 0 && <p className="small muted">{active.length ? t('مفيش فواتير لسه.') : t('ضيف مورد الأول، وبعدها سجّل فواتيره.')}</p>}
      {data.bills.map((b) => (
        <div key={b.id} className={`card grid gap-2${b.status === 'void' ? ' voided' : ''}`} data-bill={b.id}>
          <div className="between"><b>{b.supplier}{b.ref ? ` · ${b.ref}` : ''}</b><span className={`pill ${STATUS[b.status].tone}`}>{t(STATUS[b.status].label)}</span></div>
          <span className="small muted">{t(CAT[b.category] ?? b.category)} · {t('تستحق يوم {v0}', { v0: b.due })}{b.note ? ` · ${b.note}` : ''}{b.void_reason ? ` · ${t('سبب الإلغاء: {v0}', { v0: b.void_reason })}` : ''}</span>
          <div className="between small"><span>{t('الفاتورة {total} ج · اتدفع {paid} ج', { total: n(b.amount), paid: n(b.paid) })}</span>
            {(b.status === 'open' || b.status === 'overdue') && <b className="num">{t('باقي {v0} ج', { v0: n(b.left) })}</b>}</div>
          {b.payments.length > 0 && <details className="small"><summary>{t('الدفعات')}</summary>
            {b.payments.map((p) => <div key={p.id} className="between small"><span>{p.day}</span><b className="num">{t('{v0} ج', { v0: n(p.amount) })}</b></div>)}
          </details>}
          {(b.status === 'open' || b.status === 'overdue') && (pay?.id === b.id
            ? <div className="grid gap-2" role="group" aria-label={t('دفعة من الفاتورة')}>
              <input className="input num" dir="ltr" inputMode="decimal" maxLength={16} disabled={busy} value={pay.amount} aria-label={t('هتدفع كام')} onChange={(e) => setPay({ ...pay, amount: money(e.target.value) })} />
              <select className="input" disabled={busy} value={pay.treasury} aria-label={t('الدفعة خرجت من')} onChange={(e) => setPay({ ...pay, treasury: e.target.value })}>
                <option value="">{t('الدفعة خرجت من: غير محددة')}</option>
                {usable.map((x) => <option key={x.key} value={x.key}>{treasuryName(x, t)}</option>)}
              </select>
              {validExpense(pay.amount) && Number(pay.amount) > Number(b.left) && <p className="err" role="alert">{t('المبلغ أكبر من الباقي في الفاتورة.')}</p>}
              <div className="row flex-wrap">
                <button type="button" className="btn sm" disabled={busy || !validExpense(pay.amount) || Number(pay.amount) > Number(b.left)} onClick={() => void payIt()}>{busy ? t('جاري الحفظ...') : t('سجّل الدفعة')}</button>
                <button type="button" className="btn sm ghost" disabled={busy} onClick={() => setPay(null)}>{t('رجوع')}</button>
              </div>
            </div>
            : <div className="row flex-wrap">
              <button type="button" className="btn sm" disabled={busy} onClick={() => { setErr(null); setNote(null); setPay({ id: b.id, amount: String(Number(b.left)), treasury: '' }); }}>{t('ادفع')}</button>
              {Number(b.paid) === 0 && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void voidIt(b)}>{t('الغي الفاتورة')}</button>}
            </div>)}
        </div>
      ))}
    </div>
  );
}
