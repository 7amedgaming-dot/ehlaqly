'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { downloadCsv, toCsv } from '@/components/barber/acc-lib';
import { onlyNumber } from '@/lib/format';
import { askConfirm } from '@/components/Dialogs';

type Books = {
  revenue_egp: number; revenue_usd: number; invoices: number; discounts_egp: number; mrr_egp: number; expenses: number; profit_egp: number;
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
  const [b, setB] = useState<Books | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ category: 'hosting', amount: '', note: '' });
  const span = useMemo(() => {
    const to = new Date(); const from = new Date();
    if (range === 'month') from.setDate(1);
    if (range === '3m') { from.setMonth(from.getMonth() - 2); from.setDate(1); }
    if (range === 'year') { from.setMonth(0); from.setDate(1); }
    return { from: iso(from), to: iso(to) };
  }, [range]);
  const load = useCallback(() => call<Books>('admin_books', { p_from: span.from, p_to: span.to }).then((x) => { setB(x); setErr(null); }).catch((e) => setErr((e as Error).message)), [span]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => {
    try { await call('admin_expense_add', { p_category: f.category, p_amount: Number(f.amount), p_note: f.note }); setF({ ...f, amount: '', note: '' }); void load(); }
    catch (e) { setErr((e as Error).message); }
  };
  const voidIt = async (id: string) => {
    if (!(await askConfirm(t('تلغي المصروف ده؟')))) return;
    try { await call('admin_expense_void', { p_id: id }); void load(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <section className="card grid gap-3">
      <div className="between"><h2 className="h3 row"><Icon name="wallet" size={22} />{t('حسابات احلقلي')}</h2>
        {b && <button className="btn sm ghost" onClick={() => downloadCsv(`ehlaqly-revenue-${span.from}.csv`, toCsv(b.by_month, [{ key: 'month', label: t('الشهر') }, { key: 'egp', label: t('جنيه') }, { key: 'usd', label: t('دولار') }, { key: 'n', label: t('فواتير') }]))}>CSV</button>}</div>
      <div className="range-seg" role="tablist">
        {([['month', 'الشهر ده'], ['3m', 'آخر 3 شهور'], ['year', 'السنة دي']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={range === k} className={range === k ? 'on' : ''} onClick={() => setRange(k)}>{l}</button>)}
      </div>
      {err && <p className="err">{err}</p>}
      {!b ? !err && <div className="empty">{t('بنحسب...')}</div> : (
        <>
          <div className="kpi-grid">
            <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(b.revenue_egp)}</b><span>{t('جنيه دخل (')}{n(b.invoices)} {t('فاتورة ·')} {n(b.revenue_usd)}$)</span></div>
            <div className="kpi"><Icon name="chart" size={20} /><b className="num">{n(b.mrr_egp)}</b><span>{t('دخل شهري ثابت (MRR)')}</span></div>
            <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(b.expenses)}</b><span>{t('جنيه مصاريف')}</span></div>
            <div className={`kpi${b.profit_egp < 0 ? ' warn' : ''}`}><Icon name="wallet" size={20} /><b className="num">{n(b.profit_egp)}</b><span>{t('جنيه ربح')}</span></div>
            <div className="kpi"><Icon name="gift" size={20} /><b className="num">{n(b.discounts_egp)}</b><span>{t('جنيه خصومات (أول شهر)')}</span></div>
          </div>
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
