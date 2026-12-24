'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { call, callOr } from '@/lib/sb';
import { downloadCsv, toCsv } from '@/components/barber/acc-lib';
import { latinDigits } from '@/lib/format';
import { askText } from '@/components/Dialogs';
import AdminTreasuries, { treasuryName, type Ledger } from '@/components/AdminTreasuries';
import AdminReportExport, { type ReportSection } from '@/components/AdminReportExport';
import AdminOutstandingInvoices, { type OutstandingInvoice } from '@/components/AdminOutstandingInvoices';
import AdminExpenseReceipt from '@/components/AdminExpenseReceipt';
import AdminSuppliers, { type Supplier } from '@/components/AdminSuppliers';
import AdminSupplierBills, { type SupplierBills } from '@/components/AdminSupplierBills';
import AdminPeriodClose from '@/components/AdminPeriodClose';
import AdminSubscriptionReport from '@/components/AdminSubscriptionReport';
import AdminFixedExpenses, { CAT, validExpense } from '@/components/AdminFixedExpenses';

type Books = {
  revenue_egp: number; revenue_usd: number; invoices: number; discounts_egp: number; mrr_egp: number; expenses: number; profit_egp: number;
  refunds_egp?: number; net_revenue_egp?: number; arr_egp?: number; branches_egp?: number; renewals_30d?: { shops: number; egp: number };
  other_revenue_egp?: number; fees_egp?: number;
  previous?: { from: string; to: string; revenue_egp: number; refunds_egp: number; expenses: number; other_revenue_egp?: number; fees_egp?: number };
  by_month: { month: string; egp: number; usd: number; n: number }[];
  by_plan: { plan: string; egp: number; n: number }[];
  by_method: { method: string; egp: number; n: number }[];
  shops: Record<string, number> | null;
  unpaid: OutstandingInvoice[];
  overdue: { id: string; shop: string; state: string; plan: string; until: string | null }[];
  expenses_by_category: { category: string; amount: number }[];
  expense_list: { id: string; day: string; category: string; amount: number; note: string; voided_at: string | null; void_reason?: string | null; schedule_id?: string | null; has_receipt?: boolean; supplier_id?: string | null }[];
};
const METHOD: Record<string, string> = { vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي', paymob: 'طريقة دفع قديمة', bank: 'تحويل بنكي', cash: 'كاش' };
const STATE: Record<string, string> = { trial: 'فترة مجانية', active: 'دافع', grace: 'مهلة', ended: 'منتهي', none: 'من غير اشتراك' };
const n = (x: number | string) => Number(x).toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
const iso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const shiftDay = (day: string, offset: number) => {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
type FinanceView = 'summary' | 'expenses' | 'suppliers' | 'treasuries' | 'invoices' | 'reports';
const FINANCE_VIEWS: { key: FinanceView; label: string; icon: string }[] = [
  { key: 'summary', label: 'الملخص', icon: 'chart' },
  { key: 'expenses', label: 'المصاريف', icon: 'receipt' },
  { key: 'suppliers', label: 'الموردين', icon: 'users' },
  { key: 'treasuries', label: 'الخزائن', icon: 'wallet' },
  { key: 'invoices', label: 'الفواتير', icon: 'receipt' },
  { key: 'reports', label: 'التقارير', icon: 'chart' },
];
// Supplier bills (A4-06, #841) are on hold: the owner stopped them on 2026-12-24. Set to true only on their word.
const SUPPLIER_BILLS_ON: boolean = false;
type Range = 'today' | 'yesterday' | '7d' | '14d' | '30d' | 'month' | '3m' | 'year';

/** احلقلي's own books: plan revenue, MRR, discounts, unpaid and overdue shops, platform expenses and profit. */
export default function AdminBooks() {
  const t = useT();
  const [range, setRange] = useState<Range>('month');
  const [view, setView] = useState<FinanceView>('summary');
  const [report, setReport] = useState<{ from: string; to: string; books: Books } | null>(null);
  const [revision, setRevision] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [ledger, setLedger] = useState<{ from: string; to: string; data: Ledger } | null>(null);
  const [ledgerErr, setLedgerErr] = useState<string | null>(null);
  const [f, setF] = useState({ category: 'hosting', amount: '', note: '', treasury: '', supplier: '' });
  // null: the server has no suppliers yet (before the migration); the rest of the books still works
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [bills, setBills] = useState<SupplierBills | null>(null);   // null: hidden, or before its migration
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  // one request id per expense draft: a retry after a lost reply returns the same row instead of a second expense
  const requestRef = useRef<{ key: string; id: string } | null>(null);
  const [expenseError, setExpenseError] = useState<string | null>(null);
  const [expenseSaved, setExpenseSaved] = useState(false);
  // A4-05c: a new expense is one-off unless chosen otherwise; the list filters both kinds
  const [kind, setKind] = useState<'oneoff' | 'fixed'>('oneoff');
  const [listKind, setListKind] = useState<'all' | 'fixed' | 'oneoff'>('all');
  const span = useMemo(() => {
    const to = iso(new Date());
    if (range === 'today') return { from: to, to };
    if (range === 'yesterday') { const day = shiftDay(to, -1); return { from: day, to: day }; }
    if (range === '7d' || range === '14d' || range === '30d') return { from: shiftDay(to, -Number(range.slice(0, -1)) + 1), to };
    const [year, month] = to.split('-').map(Number);
    const firstMonth = range === 'year' ? 0 : month - (range === '3m' ? 3 : 1);
    return { from: new Date(Date.UTC(year, firstMonth, 1)).toISOString().slice(0, 10), to };
  }, [range]);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    void call<Books>('admin_books', { p_from: span.from, p_to: span.to })
      .then((books) => { if (active) { setReport({ ...span, books }); setErr(null); } })
      .catch((e) => { if (active) setErr((e as Error).message); });
    void call<Ledger>('admin_ledger', { p_from: span.from, p_to: span.to })
      .then((data) => { if (active) { setLedger({ ...span, data }); setLedgerErr(null); } })
      .catch((e) => { if (active) setLedgerErr((e as Error).message); });
    void callOr<{ suppliers: Supplier[] } | null>('admin_suppliers', { p_from: span.from, p_to: span.to }, async () => null)
      .then((value) => { if (active) setSuppliers(value && Array.isArray(value.suppliers) ? value.suppliers : null); })
      .catch((e) => { if (active) setErr((e as Error).message); });
    if (SUPPLIER_BILLS_ON) void callOr<SupplierBills | null>('admin_supplier_bills', {}, async () => null)
      .then((value) => { if (active) setBills(value && Array.isArray(value.bills) ? value : null); })
      .catch((e) => { if (active) setErr((e as Error).message); });
    return () => { active = false; };
  }, [span, revision]);
  const b = report?.from === span.from && report.to === span.to ? report.books : null;
  const currentLedger = ledger?.from === span.from && ledger.to === span.to ? ledger : null;
  const add = async () => {
    if (savingRef.current || !validExpense(f.amount)) return;
    savingRef.current = true;
    setSaving(true);
    setExpenseError(null);
    setExpenseSaved(false);
    const key = JSON.stringify([f.category, f.amount, f.note, f.treasury, f.supplier]);
    if (requestRef.current?.key !== key) requestRef.current = { key, id: crypto.randomUUID() };
    try {
      await call('admin_expense_add', { p_category: f.category, p_amount: Number(f.amount), p_note: f.note, p_request: requestRef.current.id, ...(f.treasury ? { p_treasury: f.treasury } : {}), ...(f.supplier ? { p_supplier: f.supplier } : {}) });
      requestRef.current = null;
      setF(value => ({ ...value, amount: '', note: '', supplier: '' }));
      setExpenseSaved(true);
      refresh();
    } catch (e) { setExpenseError((e as Error).message); }
    finally { savingRef.current = false; setSaving(false); }
  };
  const voidIt = async (id: string) => {
    const reason = await askText(t('ليه هتلغي المصروف ده؟ السبب بيتسجل في السجل.'), { ok: t('الغي المصروف'), required: true });
    if (reason === null) return;
    try { await call('admin_expense_void', { p_id: id, p_reason: reason }); refresh(); } catch (e) { setErr((e as Error).message); }
  };
  const linkSupplier = async (id: string, supplier: string) => {
    try { await call('admin_expense_supplier_set', { p_expense: id, p_supplier: supplier || null }); refresh(); } catch (e) { setErr((e as Error).message); }
  };
  const title = t('حسابات احلقلي');
  const sections: ReportSection[] = b ? [
    { title: t('الملخص'), headers: [t('المؤشر'), t('القيمة')], rows: [
      [t('الدخل بالجنيه'), b.revenue_egp], [t('الدخل بالدولار'), b.revenue_usd], [t('فواتير'), b.invoices],
      [t('جنيه خصومات'), b.discounts_egp], [t('جنيه مرتجعات'), b.refunds_egp ?? 0], [t('صافي الدخل'), b.net_revenue_egp ?? b.revenue_egp],
      [t('دخل شهري ثابت (MRR)'), b.mrr_egp], [t('دخل سنوي ثابت (ARR)'), b.arr_egp ?? 0], [t('دخل الفروع'), b.branches_egp ?? 0],
      [t('إيراد تاني'), b.other_revenue_egp ?? 0], [t('رسوم التحويل'), b.fees_egp ?? 0],
      [t('جنيه مصاريف'), b.expenses], [t('جنيه ربح'), b.profit_egp],
      [t('تجديدات متوقعة في 30 يوم (مش متحصّلة)'), b.renewals_30d?.egp ?? 0],
    ] },
    { title: t('كل شهر'), headers: [t('الشهر'), t('جنيه'), t('دولار'), t('فواتير')], rows: b.by_month.map((m) => [m.month, m.egp, m.usd, m.n]) },
    { title: t('كل باقة'), headers: [t('الباقة'), t('جنيه'), t('فواتير')], rows: b.by_plan.map((p) => [p.plan, p.egp, p.n]) },
    { title: t('طريقة الدفع'), headers: [t('الطريقة'), t('جنيه'), t('فواتير')], rows: b.by_method.map((p) => [t(METHOD[p.method] ?? p.method), p.egp, p.n]) },
    { title: t('مصاريف المنصة'), headers: [t('الفئة'), t('جنيه')], rows: b.expenses_by_category.map((e) => [t(CAT[e.category] ?? e.category), e.amount]) },
    ...(suppliers?.length ? [{ title: t('الموردين'), headers: [t('المورد'), t('جنيه')], rows: suppliers.filter((s) => Number(s.paid) > 0).map((s) => [s.name, s.paid]) }] : []),
    ...(bills?.suppliers.length ? [{ title: t('اللي عليك للموردين النهارده'), headers: [t('المورد'), t('جنيه'), t('منه متأخر')], rows: bills.suppliers.map((s) => [s.name, s.owed, s.overdue]) }] : []),
    { title: t('حالة الاشتراكات'), headers: [t('الحالة'), t('المحلات')], rows: Object.entries(b.shops ?? {}).map(([state, count]) => [t(STATE[state] ?? state), count]) },
  ] : [];
  return (<>
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="wallet" size={22} />{t('السيستم المالي لاحلقلي')}</h2>
      <p className="small muted">{t('حسابات المنصة فقط، منفصلة عن حسابات المحلات.')}</p>
      <div className="chips flex-wrap" role="group" aria-label={t('السيستم المالي لاحلقلي')}>
        {FINANCE_VIEWS.filter(({ key }) => key !== 'suppliers' || suppliers).map(({ key, label, icon }) => (
          <button key={key} type="button" className={`chip${view === key ? ' on' : ''}`} aria-pressed={view === key} disabled={saving} onClick={() => setView(key)}>
            <Icon name={icon} size={16} /> {t(label)}
          </button>
        ))}
      </div>
      <div className="chips flex-wrap" role="tablist" aria-label={t('الفترة المالية')}>
        {([['today', 'النهارده'], ['yesterday', 'أمس'], ['7d', 'آخر 7 أيام'], ['14d', 'آخر 14 يوم'], ['30d', 'آخر 30 يوم'], ['month', 'الشهر ده'], ['3m', 'آخر 3 شهور'], ['year', 'السنة دي']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={range === k} className={`chip${range === k ? ' on' : ''}`} disabled={saving} onClick={() => { setRange(k); setErr(null); }}>{t(l)}</button>)}
      </div>
      {err && <p className="err">{err}</p>}
      {!b ? !err && <div className="empty">{t('بنحسب...')}</div> : (
        <>
          <div hidden={view !== 'reports'}>
          <div className="grid gap-3">
          <div className="chips flex-wrap">
            <AdminReportExport title={title} period={t('من {from} إلى {to}', span)} file={`ehlaqly-books-${span.from}-${span.to}`} sections={sections} />
            <button type="button" className="btn sm ghost" onClick={() => downloadCsv(`ehlaqly-revenue-${span.from}.csv`, toCsv(b.by_month, [{ key: 'month', label: t('الشهر') }, { key: 'egp', label: t('جنيه') }, { key: 'usd', label: t('دولار') }, { key: 'n', label: t('فواتير') }]))}>{t('الإيراد الشهري CSV')}</button>
          </div>
          </div>
          </div>
          <div hidden={view !== 'summary'}>
          <div className="grid gap-3">
          <div className="kpi-grid">
            <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(b.revenue_egp)}</b><span>{t('جنيه دخل (')}{n(b.invoices)} {t('فاتورة ·')} {n(b.revenue_usd)}$)</span></div>
            <div className="kpi"><Icon name="chart" size={20} /><b className="num">{n(b.mrr_egp)}</b><span>{t('دخل شهري ثابت (MRR)')}</span></div>
            <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(b.expenses)}</b><span>{t('جنيه مصاريف')}</span></div>
            <div className={`kpi${b.profit_egp < 0 ? ' warn' : ''}`}><Icon name="wallet" size={20} /><b className="num">{n(b.profit_egp)}</b><span>{t('جنيه ربح')}</span></div>
          </div>
          {b.renewals_30d && <p className="note"><span>{t('متوقع يتجدد في الـ 30 يوم الجايين: {n} محل بحوالي {egp} ج. ده توقع، مش فلوس اتحصّلت.', { n: n(b.renewals_30d.shops), egp: n(b.renewals_30d.egp) })}</span></p>}
          </div>
          </div>
          <div hidden={view !== 'reports'}>
          <div className="grid gap-3">
          <div className="kpi-grid">
            <div className="kpi"><Icon name="gift" size={20} /><b className="num">{n(b.discounts_egp)}</b><span>{t('جنيه خصومات')}</span></div>
            <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(b.refunds_egp ?? 0)}</b><span>{t('جنيه مرتجعات')}</span></div>
            <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(b.net_revenue_egp ?? b.revenue_egp)}</b><span>{t('صافي الدخل (بعد المرتجعات)')}</span></div>
            <div className="kpi"><Icon name="chart" size={20} /><b className="num">{n(b.arr_egp ?? 0)}</b><span>{t('دخل سنوي ثابت (ARR)')}</span></div>
            {!!b.other_revenue_egp && <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(b.other_revenue_egp)}</b><span>{t('إيراد تاني')}</span></div>}
            {!!b.fees_egp && <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(b.fees_egp)}</b><span>{t('رسوم التحويل')}</span></div>}
          </div>

          {b.previous && <div className="chips" aria-label={t('مقارنة بالفترة اللي قبلها')}>
            <span className="small muted">{t('مقارنة بالفترة اللي قبلها ({from} – {to}):', { from: b.previous.from, to: b.previous.to })}</span>
            <Delta label={t('الدخل')} now={b.revenue_egp} before={b.previous.revenue_egp} />
            <Delta label={t('الربح')} now={b.profit_egp} before={b.previous.revenue_egp + Number(b.previous.other_revenue_egp ?? 0) - b.previous.refunds_egp - b.previous.expenses - Number(b.previous.fees_egp ?? 0)} />
            <Delta label={t('المصاريف')} now={b.expenses} before={b.previous.expenses} lowerIsBetter />
          </div>}
          {b.shops && <div className="chips">{Object.entries(b.shops).map(([k, v]) => <span key={k} className="chip">{STATE[k] ?? k}: <b className="num">{n(v)}</b></span>)}</div>}
          {b.by_month.length > 0 && <div className="grid gap-1"><b>{t('كل شهر')}</b>{b.by_month.map((m) => <div key={m.month} className="between small"><span>{m.month}</span><span className="num">{n(m.n)} {t('فاتورة ·')} <b>{n(m.egp)} {t('ج')}</b></span></div>)}</div>}
          {b.by_plan.length > 0 && <div className="grid gap-1"><b>{t('كل باقة')}</b>{b.by_plan.map((p) => <div key={p.plan} className="between small"><span>{p.plan}</span><span className="num">{n(p.n)} · <b>{n(p.egp)} {t('ج')}</b></span></div>)}</div>}
          {b.by_method.length > 0 && <div className="grid gap-1"><b>{t('طريقة الدفع')}</b>{b.by_method.map((p) => <div key={p.method} className="between small"><span>{METHOD[p.method] ?? p.method}</span><span className="num">{n(p.n)} · <b>{n(p.egp)} {t('ج')}</b></span></div>)}</div>}
          </div>
          </div>
          {view === 'reports' && <AdminSubscriptionReport from={span.from} to={span.to} revision={revision} />}
          <div hidden={view !== 'reports'}><AdminPeriodClose revision={revision} onChange={refresh} /></div>
          <div hidden={view !== 'invoices'}>
          <div className="grid gap-3">
          <AdminOutstandingInvoices invoices={b.unpaid} />
          {b.overdue.length > 0 && <div className="grid gap-1"><b className="row"><Icon name="clock" size={16} />{t('اشتراكات خلصت أو في المهلة (')}{n(b.overdue.length)})</b>
            {b.overdue.map((o) => <div key={o.id} className="between small"><span>{o.shop} · {o.plan}</span><span className="pill warn">{STATE[o.state] ?? o.state}</span></div>)}</div>}
          </div>
          </div>
          {suppliers && <div hidden={view !== 'suppliers'}><div className="grid gap-3">
            {bills && <AdminSupplierBills data={bills} suppliers={suppliers} treasuries={currentLedger?.data.treasuries ?? []} onChange={refresh} />}
            <AdminSuppliers suppliers={suppliers} onChange={refresh} />
          </div></div>}
          <div hidden={view !== 'expenses'}>
          <div className="grid gap-3">
          <b className="row"><Icon name="receipt" size={18} />{t('مصاريف المنصة')}</b>
          <div className="chips" role="group" aria-label={t('نوع المصروف')}>
            {([['oneoff', 'لمرة واحدة'], ['fixed', 'ثابت شهريًا']] as const).map(([k, l]) => <button key={k} type="button" className={`chip${kind === k ? ' on' : ''}`} aria-pressed={kind === k} disabled={saving} onClick={() => setKind(k)}>{t(l)}</button>)}
          </div>
          <div hidden={kind !== 'fixed'}>
            <AdminFixedExpenses from={span.from} to={span.to} revision={revision} treasuries={currentLedger?.data.treasuries ?? []} onChange={refresh} />
          </div>
          <div hidden={kind !== 'oneoff'} className="grid gap-3">
          <p className="small muted">{t('المصروف الجديد بيتسجل بتاريخ النهارده بتوقيت القاهرة.')}</p>
          <div className="chips">{Object.entries(CAT).map(([k, v]) => <button key={k} className={`chip${f.category === k ? ' on' : ''}`} disabled={saving} aria-pressed={f.category === k} onClick={() => setF({ ...f, category: k })}>{t(v)}</button>)}</div>
          <div className="two-inputs">
            <input className="input num" dir="ltr" inputMode="decimal" maxLength={16} disabled={saving} value={f.amount} onChange={(e) => { setExpenseSaved(false); setF({ ...f, amount: latinDigits(e.target.value).replace(/٫/g, '.') }); }} placeholder={t('المبلغ بالجنيه')} aria-label={t('المبلغ بالجنيه')} />
            <input className="input" maxLength={160} disabled={saving} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t('ملاحظة (مثلاً: Railway نوفمبر)')} aria-label={t('ملاحظة (مثلاً: Railway نوفمبر)')} />
          </div>
          {currentLedger?.data.treasuries && <select className="input" disabled={saving} value={f.treasury} aria-label={t('المصروف خرج من')} onChange={(e) => setF({ ...f, treasury: e.target.value })}>
            <option value="">{t('المصروف خرج من: غير محددة')}</option>
            {currentLedger.data.treasuries.filter((x) => x.active && x.kind !== 'unassigned' && x.kind !== 'paymob_clearing').map((x) => <option key={x.key} value={x.key}>{treasuryName(x, t)}</option>)}
          </select>}
          {!!suppliers?.some((s) => s.active) && <select className="input" disabled={saving} value={f.supplier} aria-label={t('المصروف اتدفع لمين')} onChange={(e) => setF({ ...f, supplier: e.target.value })}>
            <option value="">{t('المصروف اتدفع لمين: من غير مورد')}</option>
            {suppliers.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>}
          {f.amount !== '' && !validExpense(f.amount) && <p className="err" role="alert">{t('اكتب مبلغ صحيح أكبر من صفر، بحد أقصى 100 مليون جنيه ورقمين بعد العلامة العشرية.')}</p>}
          {expenseError && <p className="err" role="alert">{expenseError}</p>}
          {expenseSaved && <p className="note ok" role="status">{t('اتسجل المصروف.')}</p>}
          <button type="button" className="btn sm" disabled={saving || !validExpense(f.amount)} onClick={add}>{t(saving ? 'جاري الحفظ...' : 'سجّل مصروف')}</button>
          </div>
          {b.expenses_by_category.map((e) => <div key={e.category} className="between small"><span>{CAT[e.category] ?? e.category}</span><b className="num">{n(e.amount)} {t('ج')}</b></div>)}
          <div className="chips" role="group" aria-label={t('عرض المصاريف')}>
            {([['all', 'الكل'], ['fixed', 'ثابت شهريًا'], ['oneoff', 'لمرة واحدة']] as const).map(([k, l]) => <button key={k} type="button" className={`chip${listKind === k ? ' on' : ''}`} aria-pressed={listKind === k} onClick={() => setListKind(k)}>{t(l)}</button>)}
          </div>
          {b.expense_list.filter((e) => listKind === 'all' || (listKind === 'fixed') === !!e.schedule_id).map((e) => (
            <div key={e.id} className="grid gap-1"><div className={`between small${e.voided_at ? ' voided' : ''}`}><span>{e.day} · {CAT[e.category] ?? e.category}{e.note ? ` · ${e.note}` : ''}{e.voided_at && e.void_reason ? ` · ${t('سبب الإلغاء: {v0}', { v0: e.void_reason })}` : ''}</span>
              <span className="row"><b className="num">{e.voided_at ? t('ملغي') : t('{v0} ج', { v0: n(e.amount) })}</b>{!e.voided_at && <button className="icon-btn" aria-label={t('الغي')} onClick={() => voidIt(e.id)}><Icon name="x" size={14} /></button>}</span></div>
              {!!suppliers?.length && (e.voided_at
                ? !!e.supplier_id && <span className="small muted">{t('المورد')}: {suppliers.find((s) => s.id === e.supplier_id)?.name}</span>
                : <label className="row small">{t('المورد')}
                  <select className="input" value={e.supplier_id ?? ''} onChange={(x) => void linkSupplier(e.id, x.target.value)}>
                    <option value="">{t('من غير مورد')}</option>
                    {suppliers.filter((s) => s.active || s.id === e.supplier_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select></label>)}
              <AdminExpenseReceipt expense={e.id} has={!!e.has_receipt} locked={!!e.voided_at} onChange={refresh} /></div>
          ))}
          </div>
          </div>
        </>
      )}
    </section>
    <div hidden={view !== 'treasuries'}>
      {ledgerErr && <p className="err" role="alert">{ledgerErr}</p>}
      {!currentLedger && !ledgerErr && <div className="empty">{t('بنحسب...')}</div>}
      {currentLedger && <AdminTreasuries ledger={currentLedger.data} to={currentLedger.to} onChange={refresh} />}
    </div>
  </>);
}

/** «الدخل ١٬٢٠٠ ج (+20%)»: this period against the one before; green when it went the good way. */
function Delta({ label, now, before, lowerIsBetter = false }: { label: string; now: number; before: number; lowerIsBetter?: boolean }) {
  const a = Number(now); const b = Number(before);
  const pct = b ? Math.round(((a - b) / Math.abs(b)) * 100) : null;
  const good = pct == null ? null : (pct >= 0) !== lowerIsBetter;
  return <span className={`chip${good == null ? '' : good ? ' ok' : ' danger'}`}>{label}: <b className="num">{n(a)}</b>
    {pct != null && <span className="num" dir="ltr">{pct > 0 ? '+' : ''}{pct}%</span>}</span>;
}
