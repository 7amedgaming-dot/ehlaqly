'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { downloadCsv, toCsv } from '@/components/barber/acc-lib';
import { onlyNumber } from '@/lib/format';
import { askConfirm } from '@/components/Dialogs';
import AdminReportExport, { type ReportSection } from '@/components/AdminReportExport';

type Books = {
  revenue_egp: number; revenue_usd: number; invoices: number; discounts_egp: number; mrr_egp: number; expenses: number; profit_egp: number;
  refunds_egp?: number; net_revenue_egp?: number; arr_egp?: number; branches_egp?: number; renewals_30d?: { shops: number; egp: number };
  previous?: { from: string; to: string; revenue_egp: number; refunds_egp: number; expenses: number };
  by_month: { month: string; egp: number; usd: number; n: number }[];
  by_plan: { plan: string; egp: number; n: number }[];
  by_method: { method: string; egp: number; n: number }[];
  shops: Record<string, number> | null;
  unpaid: { id: string; shop: string; plan: string; egp: number; created_at: string; submitted: boolean; days: number }[];
  overdue: { id: string; shop: string; state: string; plan: string; until: string | null }[];
  expenses_by_category: { category: string; amount: number }[];
  expense_list: { id: string; day: string; category: string; amount: number; note: string; voided_at: string | null }[];
};
const CAT: Record<string, string> = { hosting: 'استضافة', messaging: 'واتساب ورسايل', ads: 'إعلانات', domain: 'دومين', tools: 'أدوات', salaries: 'مرتبات', other: 'تاني' };
const METHOD: Record<string, string> = { vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي', paymob: 'Paymob' };
const STATE: Record<string, string> = { trial: 'شهر مجاني', active: 'دافع', grace: 'مهلة', ended: 'منتهي', none: 'من غير اشتراك' };
const n = (x: number | string) => Number(x).toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
const iso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

/** احلقلي's own books: plan revenue, MRR, discounts, unpaid and overdue shops, platform expenses and profit. */
export default function AdminBooks() {
  const t = useT();
  const [range, setRange] = useState<'month' | '3m' | 'year'>('month');
  const [report, setReport] = useState<{ from: string; to: string; books: Books } | null>(null);
  const [revision, setRevision] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ category: 'hosting', amount: '', note: '' });
  const span = useMemo(() => {
    const to = iso(new Date());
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
    return () => { active = false; };
  }, [span, revision]);
  const b = report?.from === span.from && report.to === span.to ? report.books : null;
  const add = async () => {
    try { await call('admin_expense_add', { p_category: f.category, p_amount: Number(f.amount), p_note: f.note }); setF({ ...f, amount: '', note: '' }); refresh(); }
    catch (e) { setErr((e as Error).message); }
  };
  const voidIt = async (id: string) => {
    if (!(await askConfirm(t('تلغي المصروف ده؟')))) return;
    try { await call('admin_expense_void', { p_id: id }); refresh(); } catch (e) { setErr((e as Error).message); }
  };
  const title = t('حسابات احلقلي');
  const sections: ReportSection[] = b ? [
    { title: t('الملخص'), headers: [t('المؤشر'), t('القيمة')], rows: [
      [t('الدخل بالجنيه'), b.revenue_egp], [t('الدخل بالدولار'), b.revenue_usd], [t('فواتير'), b.invoices],
      [t('جنيه خصومات'), b.discounts_egp], [t('جنيه مرتجعات'), b.refunds_egp ?? 0], [t('صافي الدخل'), b.net_revenue_egp ?? b.revenue_egp],
      [t('دخل شهري ثابت (MRR)'), b.mrr_egp], [t('دخل سنوي ثابت (ARR)'), b.arr_egp ?? 0], [t('دخل الفروع'), b.branches_egp ?? 0],
      [t('جنيه مصاريف'), b.expenses], [t('جنيه ربح'), b.profit_egp],
      [t('تجديدات متوقعة في 30 يوم (مش متحصّلة)'), b.renewals_30d?.egp ?? 0],
    ] },
    { title: t('كل شهر'), headers: [t('الشهر'), t('جنيه'), t('دولار'), t('فواتير')], rows: b.by_month.map((m) => [m.month, m.egp, m.usd, m.n]) },
    { title: t('كل باقة'), headers: [t('الباقة'), t('جنيه'), t('فواتير')], rows: b.by_plan.map((p) => [p.plan, p.egp, p.n]) },
    { title: t('طريقة الدفع'), headers: [t('الطريقة'), t('جنيه'), t('فواتير')], rows: b.by_method.map((p) => [t(METHOD[p.method] ?? p.method), p.egp, p.n]) },
    { title: t('مصاريف المنصة'), headers: [t('الفئة'), t('جنيه')], rows: b.expenses_by_category.map((e) => [t(CAT[e.category] ?? e.category), e.amount]) },
    { title: t('حالة الاشتراكات'), headers: [t('الحالة'), t('المحلات')], rows: Object.entries(b.shops ?? {}).map(([state, count]) => [t(STATE[state] ?? state), count]) },
  ] : [];
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="wallet" size={22} />{title}</h2>
      <div className="range-seg" role="tablist">
        {([['month', 'الشهر ده'], ['3m', 'آخر 3 شهور'], ['year', 'السنة دي']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={range === k} className={range === k ? 'on' : ''} onClick={() => { setRange(k); setErr(null); }}>{t(l)}</button>)}
      </div>
      {err && <p className="err">{err}</p>}
      {!b ? !err && <div className="empty">{t('بنحسب...')}</div> : (
        <>
          <div className="chips">
            <AdminReportExport title={title} period={t('من {from} إلى {to}', span)} file={`ehlaqly-books-${span.from}-${span.to}`} sections={sections} />
            <button type="button" className="btn sm ghost" onClick={() => downloadCsv(`ehlaqly-revenue-${span.from}.csv`, toCsv(b.by_month, [{ key: 'month', label: t('الشهر') }, { key: 'egp', label: t('جنيه') }, { key: 'usd', label: t('دولار') }, { key: 'n', label: t('فواتير') }]))}>{t('الإيراد الشهري CSV')}</button>
          </div>
          <div className="kpi-grid">
            <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(b.revenue_egp)}</b><span>{t('جنيه دخل (')}{n(b.invoices)} {t('فاتورة ·')} {n(b.revenue_usd)}$)</span></div>
            <div className="kpi"><Icon name="chart" size={20} /><b className="num">{n(b.mrr_egp)}</b><span>{t('دخل شهري ثابت (MRR)')}</span></div>
            <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(b.expenses)}</b><span>{t('جنيه مصاريف')}</span></div>
            <div className={`kpi${b.profit_egp < 0 ? ' warn' : ''}`}><Icon name="wallet" size={20} /><b className="num">{n(b.profit_egp)}</b><span>{t('جنيه ربح')}</span></div>
            <div className="kpi"><Icon name="gift" size={20} /><b className="num">{n(b.discounts_egp)}</b><span>{t('جنيه خصومات')}</span></div>
            <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(b.refunds_egp ?? 0)}</b><span>{t('جنيه مرتجعات')}</span></div>
            <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(b.net_revenue_egp ?? b.revenue_egp)}</b><span>{t('صافي الدخل (بعد المرتجعات)')}</span></div>
            <div className="kpi"><Icon name="chart" size={20} /><b className="num">{n(b.arr_egp ?? 0)}</b><span>{t('دخل سنوي ثابت (ARR)')}</span></div>
          </div>
          {b.renewals_30d && <p className="note"><span>{t('متوقع يتجدد في الـ 30 يوم الجايين: {n} محل بحوالي {egp} ج. ده توقع، مش فلوس اتحصّلت.', { n: n(b.renewals_30d.shops), egp: n(b.renewals_30d.egp) })}</span></p>}
          {b.previous && <div className="chips" aria-label={t('مقارنة بالفترة اللي قبلها')}>
            <span className="small muted">{t('مقارنة بالفترة اللي قبلها ({from} – {to}):', { from: b.previous.from, to: b.previous.to })}</span>
            <Delta label={t('الدخل')} now={b.revenue_egp} before={b.previous.revenue_egp} />
            <Delta label={t('الربح')} now={b.profit_egp} before={b.previous.revenue_egp - b.previous.refunds_egp - b.previous.expenses} />
            <Delta label={t('المصاريف')} now={b.expenses} before={b.previous.expenses} lowerIsBetter />
          </div>}
          {b.shops && <div className="chips">{Object.entries(b.shops).map(([k, v]) => <span key={k} className="chip">{STATE[k] ?? k}: <b className="num">{n(v)}</b></span>)}</div>}
          {b.by_month.length > 0 && <div className="grid gap-1"><b>{t('كل شهر')}</b>{b.by_month.map((m) => <div key={m.month} className="between small"><span>{m.month}</span><span className="num">{n(m.n)} {t('فاتورة ·')} <b>{n(m.egp)} {t('ج')}</b></span></div>)}</div>}
          {b.by_plan.length > 0 && <div className="grid gap-1"><b>{t('كل باقة')}</b>{b.by_plan.map((p) => <div key={p.plan} className="between small"><span>{p.plan}</span><span className="num">{n(p.n)} · <b>{n(p.egp)} {t('ج')}</b></span></div>)}</div>}
          {b.by_method.length > 0 && <div className="grid gap-1"><b>{t('طريقة الدفع')}</b>{b.by_method.map((p) => <div key={p.method} className="between small"><span>{METHOD[p.method] ?? p.method}</span><span className="num">{n(p.n)} · <b>{n(p.egp)} {t('ج')}</b></span></div>)}</div>}
          {b.unpaid.length > 0 && <div className="grid gap-1"><b className="row"><Icon name="alert" size={16} />{t('مستني دفع (')}{n(b.unpaid.length)})</b>
            {b.unpaid.map((u) => <div key={u.id} className="between small"><span>{u.shop} · {u.plan} {t('· من')} {n(u.days)} {t('يوم')}{u.submitted ? t(' · بعت التحويل') : ''}</span><b className="num">{n(u.egp)} {t('ج')}</b></div>)}</div>}
          {b.overdue.length > 0 && <div className="grid gap-1"><b className="row"><Icon name="clock" size={16} />{t('اشتراكات خلصت أو في المهلة (')}{n(b.overdue.length)})</b>
            {b.overdue.map((o) => <div key={o.id} className="between small"><span>{o.shop} · {o.plan}</span><span className="pill warn">{STATE[o.state] ?? o.state}</span></div>)}</div>}
          <hr />
          <b className="row"><Icon name="receipt" size={18} />{t('مصاريف المنصة')}</b>
          <div className="chips">{Object.entries(CAT).map(([k, v]) => <button key={k} className={`chip${f.category === k ? ' on' : ''}`} onClick={() => setF({ ...f, category: k })}>{v}</button>)}</div>
          <div className="two-inputs">
            <input className="input num" dir="ltr" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: onlyNumber(e.target.value) })} placeholder={t('المبلغ بالجنيه')} aria-label={t('المبلغ بالجنيه')} />
            <input className="input" maxLength={160} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={t('ملاحظة (مثلاً: Railway نوفمبر)')} aria-label={t('ملاحظة (مثلاً: Railway نوفمبر)')} />
          </div>
          <button className="btn sm" disabled={!f.amount} onClick={add}>{t('سجّل مصروف')}</button>
          {b.expenses_by_category.map((e) => <div key={e.category} className="between small"><span>{CAT[e.category] ?? e.category}</span><b className="num">{n(e.amount)} {t('ج')}</b></div>)}
          {b.expense_list.map((e) => (
            <div key={e.id} className={`between small${e.voided_at ? ' voided' : ''}`}><span>{e.day} · {CAT[e.category] ?? e.category}{e.note ? ` · ${e.note}` : ''}</span>
              <span className="row"><b className="num">{e.voided_at ? t('ملغي') : t('{v0} ج', { v0: n(e.amount) })}</b>{!e.voided_at && <button className="icon-btn" aria-label={t('الغي')} onClick={() => voidIt(e.id)}><Icon name="x" size={14} /></button>}</span></div>
          ))}
        </>
      )}
    </section>
  );
}

/** «الدخل ١٬٢٠٠ ج (+20%)»: this period against the one before; green when it went the good way. */
function Delta({ label, now, before, lowerIsBetter = false }: { label: string; now: number; before: number; lowerIsBetter?: boolean }) {
  const a = Number(now); const b = Number(before);
  const pct = b ? Math.round(((a - b) / Math.abs(b)) * 100) : null;
  const good = pct == null ? null : (pct >= 0) !== lowerIsBetter;
  return <span className={`chip${good == null ? '' : good ? ' ok' : ' danger'}`}>{label}: <b className="num">{n(a)}</b>
    {pct != null && <span className="num" dir="ltr">{pct > 0 ? '+' : ''}{pct}%</span>}</span>;
}
