'use client';
import { useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';

export type Supplier = { id: string; name: string; contact: string; terms: string; active: boolean; paid: number; payments: number; paid_total: number;
  recent: { id: string; day: string; amount: number; note: string }[] };
const n = (x: number | string) => Number(x).toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
const EMPTY = { id: '', name: '', contact: '', terms: '' };

/** The platform's suppliers: who they are, what was agreed, and what was paid to each. It shows payments; what is owed is in AdminSupplierBills. */
export default function AdminSuppliers({ suppliers, onChange }: { suppliers: Supplier[]; onChange: () => void }) {
  const t = useT();
  const [f, setF] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // one request id per draft: a retry after a lost reply returns the same supplier
  const request = useRef<string | null>(null);
  const run = async (job: () => Promise<unknown>, done: string) => {
    setBusy(true); setErr(null); setNote(null);
    try { await job(); setNote(done); onChange(); return true; }
    catch (e) { setErr((e as Error).message); return false; }
    finally { setBusy(false); }
  };
  const close = () => { setF(EMPTY); setOpen(false); request.current = null; };
  const save = async () => {
    request.current ??= crypto.randomUUID();
    if (await run(() => call('admin_supplier_save', { p_id: f.id || null, p_name: f.name.trim(), p_contact: f.contact.trim(), p_terms: f.terms.trim(),
      p_request: f.id ? null : request.current }), t('المورد اتحفظ.'))) close();
  };
  return (
    <div className="grid gap-3">
      <div className="between">
        <b className="row"><Icon name="users" size={18} />{t('الموردين')}</b>
        <button type="button" className="btn sm ghost" disabled={busy} aria-expanded={open} onClick={() => { if (open) close(); else setOpen(true); }}>
          <Icon name={open ? 'x' : 'plus'} size={16} />{open ? t('اقفل') : t('مورد جديد')}</button>
      </div>
      <p className="small muted">{t('الأرقام هنا اللي اتدفع فعلًا للمورد من المصاريف، مش اللي عليك ليه.')}</p>
      {open && <div className="grid gap-2" role="group" aria-label={t('بيانات المورد')}>
        <input className="input" maxLength={80} disabled={busy} value={f.name} placeholder={t('اسم المورد')} aria-label={t('اسم المورد')} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className="input" maxLength={160} disabled={busy} value={f.contact} placeholder={t('رقم أو إيميل المورد (اختياري)')} aria-label={t('رقم أو إيميل المورد (اختياري)')} onChange={(e) => setF({ ...f, contact: e.target.value })} />
        <textarea className="input" maxLength={500} rows={2} disabled={busy} value={f.terms} placeholder={t('الاتفاق معاه وملاحظاتك (اختياري)')} aria-label={t('الاتفاق معاه وملاحظاتك (اختياري)')} onChange={(e) => setF({ ...f, terms: e.target.value })} />
        <button type="button" className="btn sm" disabled={busy || f.name.trim().length < 2} onClick={() => void save()}>{busy ? t('جاري الحفظ...') : t('احفظ المورد')}</button>
      </div>}
      {err && <p className="err" role="alert">{err}</p>}
      {note && <p className="note ok" role="status">{note}</p>}
      {suppliers.length === 0 && <p className="small muted">{t('مفيش موردين لسه. ضيف المورد، وبعدها اختاره وانت بتسجل المصروف.')}</p>}
      {suppliers.map((s) => (
        <div key={s.id} className="card grid gap-2">
          <div className="between"><b>{s.name}</b><b className="num">{t('{v0} ج', { v0: n(s.paid) })}</b></div>
          <span className="small muted">{t('{n} دفعة في الفترة · {total} ج من الأول', { n: n(s.payments), total: n(s.paid_total) })}</span>
          {s.contact && <span className="small" dir="auto">{s.contact}</span>}
          {s.terms && <span className="small" style={{ whiteSpace: 'pre-wrap' }}>{s.terms}</span>}
          {!s.active && <span className="pill off">{t('متوقف')}</span>}
          {s.recent.length > 0 && <details className="small"><summary>{t('آخر الدفعات')}</summary>
            {s.recent.map((r) => <div key={r.id} className="between small"><span>{r.day}{r.note ? ` · ${r.note}` : ''}</span><b className="num">{t('{v0} ج', { v0: n(r.amount) })}</b></div>)}
          </details>}
          <div className="row flex-wrap">
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { setF({ id: s.id, name: s.name, contact: s.contact, terms: s.terms }); setOpen(true); }}><Icon name="edit" size={16} />{t('عدّل')}</button>
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void run(() => call('admin_supplier_active', { p_id: s.id, p_active: !s.active }), t('المورد اتحفظ.'))}>{s.active ? t('وقّف') : t('شغّل تاني')}</button>
          </div>
        </div>
      ))}
    </div>
  );
}
