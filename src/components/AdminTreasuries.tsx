'use client';
import { useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { askConfirm, askText } from '@/components/Dialogs';
import { latinDigits } from '@/lib/format';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';

export type Treasury = { key: string; name: string; kind: string; active: boolean; opened: boolean; balance: number };
export type Ledger = {
  treasuries?: Treasury[];
  entries?: { id: string; ref: number; day: string; kind: string; source_type: string | null; memo: string; reason: string | null;
    reversed_by: string | null; lines: { account: string; treasury: string | null; amount: number }[] }[];
};
const KIND: Record<string, string> = { cash: 'كاش', vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي', bank: 'بنك', other: 'تاني' };
const ENTRY: Record<string, string> = { revenue: 'إيراد', refund: 'مرتجع', expense: 'مصروف', transfer: 'تحويل', fee: 'رسوم', adjustment: 'تسوية', opening: 'رصيد البداية', reversal: 'قيد عكسي' };
const INCOME: Record<string, string> = { marketing: 'تسويق', services: 'خدمات', misc: 'تاني' };
const PAGE = 20;
const egp = (piasters: number) => (Number(piasters) / 100).toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
const money = (value: string) => latinDigits(value).replace(/٫/g, '.');
const valid = (value: string, zero = false) => /^\d{1,8}(?:\.\d{1,2})?$/.test(value) && (zero || Number(value) > 0) && Number(value) <= 50000000;
/** The system's own two are translated; the owner's names are shown as typed. */
export const treasuryName = (tr: Treasury, t: (s: string) => string) =>
  tr.kind === 'unassigned' ? t('غير محددة') : tr.kind === 'paymob_clearing' ? t('خزنة دفع قديمة') : tr.name;

type Mode = 'add' | 'opening' | 'transfer' | 'income';
const EMPTY = { name: '', kind: 'vodafone_cash', from: '', to: '', amount: '', fee: '', memo: '', category: 'marketing', day: '' };

/** احلقلي's treasuries: balances, opening balance, transfers, other income and the ledger's last entries. */
export default function AdminTreasuries({ ledger, to, onChange }: { ledger: Ledger; to: string; onChange: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<Mode | null>(null);
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [shown, setShown] = useState(PAGE);
  // one request id per draft: a retry after a lost reply never posts twice
  const request = useRef<{ key: string; id: string } | null>(null);
  const all = ledger.treasuries ?? [];
  const entries = ledger.entries ?? [];
  const open = all.filter((x) => x.active && x.kind !== 'paymob_clearing');
  // A retired clearing account is never a new payment target. Historical movements remain readable.
  const visible = all.filter(x => x.kind !== 'paymob_clearing' || x.balance !== 0 || entries.some(e => e.lines.some(l => l.treasury === x.key)));
  const nameOf = (key: string | null) => { const x = all.find((y) => y.key === key); return x ? treasuryName(x, t) : ''; };

  const start = (next: Mode, from = '') => { setMode(mode === next && !from ? null : next); setF({ ...EMPTY, from }); setErr(null); setSaved(false); };
  const run = async (job: () => Promise<unknown>) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setErr(null); setSaved(false);
    try { await job(); setSaved(true); onChange(); return true; }
    catch (e) { setErr((e as Error).message); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const ready = mode === 'add' ? f.name.trim().length >= 2
    : mode === 'opening' ? valid(f.amount)
    : mode === 'transfer' ? !!f.from && !!f.to && f.from !== f.to && valid(f.amount) && (!f.fee || valid(f.fee, true))
    : mode === 'income' ? !!f.from && valid(f.amount) && f.memo.trim().length >= 3 : false;
  const save = async () => {
    if (!ready) return;
    const key = JSON.stringify([mode, f]);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    const p_request = request.current.id;
    const day = f.day ? { p_day: f.day } : {};
    const done = await run(() =>
      mode === 'add' ? call('admin_treasury_add', { p_name: f.name.trim(), p_kind: f.kind, p_request })
      : mode === 'opening' ? call('admin_treasury_opening', { p_treasury: f.from, p_amount: Number(f.amount), p_request, ...day })
      : mode === 'transfer' ? call('admin_ledger_transfer', { p_from: f.from, p_to: f.to, p_amount: Number(f.amount), p_request, p_fee: Number(f.fee || 0), p_memo: f.memo.trim(), ...day })
      : call('admin_ledger_revenue', { p_treasury: f.from, p_category: f.category, p_amount: Number(f.amount), p_memo: f.memo.trim(), p_request, ...day }));
    if (done) { request.current = null; setMode(null); setF(EMPTY); }
  };
  const rename = async (x: Treasury) => {
    const name = await askText(t('الاسم الجديد لـ {v0}', { v0: x.name }), { ok: t('احفظ'), required: true });
    if (name !== null) await run(() => call('admin_treasury_set', { p_treasury: x.key, p_name: name, p_active: x.active }));
  };
  const toggle = async (x: Treasury) => {
    if (x.active && !(await askConfirm(t('تقفل خزنة {v0}؟', { v0: x.name }), { ok: t('اقفل الخزنة') }))) return;
    await run(() => call('admin_treasury_set', { p_treasury: x.key, p_name: x.name, p_active: !x.active }));
  };
  const reverse = async (id: string) => {
    const reason = await askText(t('ليه هتعكس القيد ده؟ السبب بيتسجل في السجل.'), { ok: t('اعكس القيد'), required: true });
    if (reason !== null) await run(() => call('admin_ledger_reverse', { p_entry: id, p_reason: reason }));
  };
  const amountInput = (field: 'amount' | 'fee', label: string) => (
    <input className="input num" dir="ltr" inputMode="decimal" maxLength={12} disabled={busy} value={f[field]} placeholder={label} aria-label={label}
      onChange={(e) => setF({ ...f, [field]: money(e.target.value) })} />
  );
  const pick = (field: 'from' | 'to', label: string) => (
    <select className="input" disabled={busy} value={f[field]} aria-label={label} onChange={(e) => setF({ ...f, [field]: e.target.value })}>
      <option value="">{label}</option>
      {open.map((x) => <option key={x.key} value={x.key}>{treasuryName(x, t)}</option>)}
    </select>
  );
  const memo = (label: string) => (
    <input className="input" maxLength={160} disabled={busy} value={f.memo} placeholder={label} aria-label={label} onChange={(e) => setF({ ...f, memo: e.target.value })} />
  );

  return (
    <section className="card grid gap-3" aria-label={t('الخزائن')}>
      <h2 className="h3 row"><Icon name="cash" size={22} />{t('الخزائن')}</h2>
      <p className="small muted">{t('الأرصدة لحد {v0}. فلوس الاشتراك بتنزل لوحدها في خزنة طريقة الدفع لو ليها خزنة واحدة مفتوحة، وإلا بتنزل في «غير محددة».', { v0: to })}</p>
      {visible.map((x) => {
        const own = x.kind !== 'unassigned' && x.kind !== 'paymob_clearing';
        return (
          <div key={x.key} className="between small">
            <span>{treasuryName(x, t)}{own ? ` · ${t(KIND[x.kind] ?? x.kind)}` : ''}{x.active ? '' : ` · ${t('مقفولة')}`}</span>
            <span className="row flex-wrap">
              <b className={`num${x.balance < 0 ? ' err' : ''}`} dir="ltr">{egp(x.balance)}</b>
              {own && x.active && !x.opened && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => start('opening', x.key)}>{t('رصيد البداية')}</button>}
              {own && <button type="button" className="icon-btn" disabled={busy} aria-label={t('غيّر اسم {v0}', { v0: x.name })} onClick={() => rename(x)}><Icon name="edit" size={14} /></button>}
              {own && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => toggle(x)}>{x.active ? t('اقفل الخزنة') : t('افتح الخزنة')}</button>}
            </span>
          </div>
        );
      })}
      <div className="chips flex-wrap">
        {([['add', 'خزنة جديدة'], ['transfer', 'تحويل بين الخزائن'], ['income', 'إيراد تاني']] as const).map(([k, l]) =>
          <button key={k} type="button" className={`chip${mode === k ? ' on' : ''}`} aria-pressed={mode === k} disabled={busy} onClick={() => start(k)}>{t(l)}</button>)}
      </div>
      {mode && (
        <div className="grid gap-2">
          {mode === 'add' && <>
            <input className="input" maxLength={60} disabled={busy} value={f.name} placeholder={t('اسم الخزنة')} aria-label={t('اسم الخزنة')} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <select className="input" disabled={busy} value={f.kind} aria-label={t('نوع الخزنة')} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              {Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
            </select>
          </>}
          {mode === 'opening' && <><b className="small">{t('رصيد البداية لخزنة {v0}', { v0: nameOf(f.from) })}</b>{amountInput('amount', t('الرصيد بالجنيه'))}</>}
          {mode === 'transfer' && <>
            <div className="two-inputs">{pick('from', t('من خزنة'))}{pick('to', t('إلى خزنة'))}</div>
            <div className="two-inputs">{amountInput('amount', t('مبلغ التحويل'))}{amountInput('fee', t('رسوم التحويل (لو فيه)'))}</div>
            {memo(t('ملاحظة التحويل'))}
          </>}
          {mode === 'income' && <>
            <p className="small muted">{t('اشتراكات المحلات بتتسجل لوحدها. ده للدخل التاني بس، ومش لفلوس إعلانات العملاء.')}</p>
            <div className="two-inputs">{pick('from', t('دخلت خزنة'))}
              <select className="input" disabled={busy} value={f.category} aria-label={t('نوع الإيراد')} onChange={(e) => setF({ ...f, category: e.target.value })}>
                {Object.entries(INCOME).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
              </select></div>
            {amountInput('amount', t('مبلغ الإيراد'))}
            {memo(t('الفلوس دي من إيه؟'))}
          </>}
          {mode !== 'add' && <label className="grid gap-1 small">{t('التاريخ (فاضي = النهارده)')}
            <input className="input" type="date" disabled={busy} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></label>}
          <button type="button" className="btn sm" disabled={busy || !ready} onClick={save}>{busy ? t('جاري الحفظ...') : t('احفظ')}</button>
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      {saved && <p className="note ok" role="status">{t('اتسجل في الدفتر.')}</p>}
      <b className="row"><Icon name="receipt" size={18} />{t('حركات الدفتر')}</b>
      {entries.length === 0 && <div className="empty">{t('مفيش حركات في الفترة دي.')}</div>}
      {entries.slice(0, shown).map((e) => {
        const into = e.lines.filter((l) => l.account === 'treasury' && l.amount > 0);
        const out = e.lines.filter((l) => l.account === 'treasury' && l.amount < 0);
        const amount = (into.length ? into : out).reduce((sum, l) => sum + Math.abs(l.amount), 0);
        const where = [out[0] && nameOf(out[0].treasury), into[0] && nameOf(into[0].treasury)].filter(Boolean).join(' ← ');
        return (
          <div key={e.id} className={`between small${e.reversed_by ? ' voided' : ''}`}>
            <span>{e.day} · #{e.ref} · {t(ENTRY[e.kind] ?? e.kind)} · {where}{e.memo ? ` · ${e.memo}` : ''}{e.reason ? ` · ${t('السبب: {v0}', { v0: e.reason })}` : ''}</span>
            <span className="row"><b className="num" dir="ltr">{!into.length ? '-' : ''}{egp(amount)}</b>
              {!e.source_type && e.kind !== 'reversal' && !e.reversed_by && <button type="button" className="icon-btn" disabled={busy} aria-label={t('اعكس القيد {v0}', { v0: e.ref })} onClick={() => reverse(e.id)}><Icon name="x" size={14} /></button>}</span>
          </div>
        );
      })}
      {entries.length > shown && <button type="button" className="btn sm ghost" onClick={() => setShown(shown + PAGE)}>{t('حركات أكتر')}</button>}
    </section>
  );
}
