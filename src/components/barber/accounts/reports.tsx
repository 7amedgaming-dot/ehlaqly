'use client';
import { useT } from '@/lib/prefs-context';
import { softFail } from '@/components/ui';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { payLabel } from '../pos-lib';
import { DiscountBox, PeriodsBox, ReceiptLookBox, SummaryCard, type Summary } from '../AccExtras';
import { KIND_NAME, downloadCsv, downloadXls, fmt, num, toCsv, type Account, type AccSettings, type Overview } from '../acc-lib';

// ============================================================ التقارير
type Report = {
  pnl: { income: number; expenses: number; staff: number; purchases: number; profit: number;
    by_day: { day: string; income: number; expenses: number; staff: number; purchases: number; profit: number }[];
    by_month: { month: string; income: number; expenses: number; staff: number; purchases: number; profit: number }[] };
  cashflow: { id: string; name: string; opening: number; in: number; out: number; closing: number }[];
  expenses_by_category: { name: string; amount: number }[];
  top_customers: { name: string; phone: string | null; visits: number; spent: number }[];
  by_barber: { barber: string; invoices: number; total: number }[];
  sales: { top_services: { name: string; n: number; amount: number }[]; top_products: { name: string; n: number; amount: number }[] };
  summary?: Summary;
};

/**
 * The owner's money cards in the one «التقارير» screen (SalesReport.tsx), for the range it picked:
 * profit and loss (CSV, print), each account's movement, expenses by type, best customers, and every branch
 * for «محل كبير». Cards hidden in «إعدادات الحسابات» stay hidden. Nothing for a barber who isn't the owner.
 */
export function AccReportCards({ shopId, from, to, yearly }: { shopId: string; from: string; to: string; yearly: boolean }) {
  const t = useT();
  const [o, setO] = useState<Overview | null>(null);
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<Overview>('acc_overview', { p_shop: shopId }).then(setO).catch(softFail(setO, null)); }, [shopId]);
  useEffect(() => {
    if (!o?.owner) return;
    setR(null); setErr(null);
    void call<Report>('acc_report', { p_shop: shopId, p_from: from, p_to: to }).then(setR).catch((e) => setErr((e as Error).message));
  }, [shopId, from, to, o?.owner]);
  if (!o?.owner) return null;
  const d = o.settings.decimals;
  const hide = new Set(o.settings.hide_cards);
  const csvPnl = () => r && downloadCsv(`ehlaqly-pnl-${from}-${to}.csv`, toCsv(r.pnl.by_day, [{ key: 'day', label: t('اليوم') }, { key: 'income', label: t('المبيعات') }, { key: 'expenses', label: t('المصاريف') }, { key: 'staff', label: t('الحلاقين') }, { key: 'purchases', label: t('المشتريات') }, { key: 'profit', label: t('الربح') }]));
  const pnlCols = [{ key: 'day', label: t('اليوم') }, { key: 'income', label: t('المبيعات') }, { key: 'expenses', label: t('المصاريف') }, { key: 'staff', label: t('الحلاقين') }, { key: 'purchases', label: t('المشتريات') }, { key: 'profit', label: t('الربح') }];
  if (err) return <p className="err">{err}</p>;
  if (!r) return <div className="empty">{t('بنحسب الربح...')}</div>;
  return (
    <>
      {r.summary && <SummaryCard s={r.summary} d={d} />}
      {!hide.has('pnl') && (
        <section className="card grid gap-2">
          <div className="between"><h3 className="desk-h"><Icon name="chart" size={18} />{t('الربح والخسارة')}</h3>
            <span className="row no-print"><button className="btn sm ghost" onClick={csvPnl}>CSV</button><button className="btn sm ghost" onClick={() => downloadXls(`ehlaqly-pnl-${from}-${to}`, r.pnl.by_day, pnlCols)}>Excel</button><button className="btn sm ghost" onClick={() => window.print()} aria-label={t('اطبع')}><Icon name="print" size={16} /></button></span></div>
          <div className="between"><span>{t('المبيعات')}</span><b className="num pos-in">{fmt(r.pnl.income, d)}</b></div>
          <div className="between"><span>{t('المصاريف')}</span><span className="num pos-out">- {fmt(r.pnl.expenses, d)}</span></div>
          <div className="between"><span>{t('الحلاقين (قبض وسلف)')}</span><span className="num pos-out">- {fmt(r.pnl.staff, d)}</span></div>
          <div className="between"><span>{t('المشتريات')}</span><span className="num pos-out">- {fmt(r.pnl.purchases, d)}</span></div>
          <hr />
          <div className="between receipt-total"><b>{t('الربح')}</b><b className={`num ${Number(r.pnl.profit) < 0 ? 'pos-out' : ''}`}>{fmt(r.pnl.profit, d)}</b></div>
          <span className="muted small">{t('محسوب من الفواتير والمصاريف المتسجلة في «الحسابات». الحجز اللي خلص من غير فاتورة بيتحسب في الدخل فوق بس.')}</span>
          {yearly && r.pnl.by_month.map((m) => <div key={m.month} className="between small"><span>{m.month}</span><span className="num">{fmt(m.income, d)} − {fmt(Number(m.expenses) + Number(m.staff) + Number(m.purchases), d)} = <b>{fmt(m.profit, d)}</b></span></div>)}
        </section>
      )}
      {!hide.has('cashflow') && (
        <section className="card grid gap-2">
          <h3 className="desk-h"><Icon name="wallet" size={18} />{t('حركة كل حساب')}</h3>
          {r.cashflow.map((c) => <div key={c.id} className="between small"><span>{t(c.name)}</span><span className="num">{fmt(c.opening, d)} + {fmt(c.in, d)} − {fmt(c.out, d)} = <b>{fmt(c.closing, d)}</b></span></div>)}
        </section>
      )}
      {!hide.has('expenses') && r.expenses_by_category.length > 0 && (
        <section className="card grid gap-2"><h3 className="desk-h"><Icon name="receipt" size={18} />{t('المصاريف حسب النوع')}</h3>
          {r.expenses_by_category.map((e) => <div key={e.name} className="between"><span>{t(e.name)}</span><b className="num">{fmt(e.amount, d)}</b></div>)}</section>
      )}
      {!hide.has('customers') && r.top_customers.length > 0 && (
        <section className="card grid gap-2"><div className="between"><h3 className="desk-h"><Icon name="heart" size={18} />{t('أحسن الزباين')}</h3>
          <button className="btn sm ghost no-print" onClick={() => downloadCsv(`ehlaqly-customers-${from}.csv`, toCsv(r.top_customers, [{ key: 'name', label: t('الاسم') }, { key: 'phone', label: t('الموبايل') }, { key: 'visits', label: t('الزيارات') }, { key: 'spent', label: t('صرف') }]))}>CSV</button></div>
          {r.top_customers.map((c, i) => <div key={i} className="between"><span>{c.name || t('زبون')} <span className="muted small">· {fmt(c.visits)} {t('زيارة')}</span></span><b className="num">{fmt(c.spent, d)}</b></div>)}</section>
      )}
      {o.tier === 1 && <Consolidated from={from} to={to} d={d} />}
    </>
  );
}

/** «محل كبير»: every branch side by side and the total. */
function Consolidated({ from, to, d }: { from: string; to: string; d: number }) {
  const t = useT();
  const [c, setC] = useState<{ shops: { id: string; name: string; pnl: { income: number; profit: number } }[]; income: number; expenses: number; profit: number } | null>(null);
  useEffect(() => { void call<typeof c>('acc_consolidated', { p_from: from, p_to: to }).then(setC).catch(softFail(setC, null)); }, [from, to]);
  if (!c || c.shops.length < 2) return null;
  return (
    <section className="card grid gap-2"><h3 className="desk-h"><Icon name="store" size={18} />{t('كل الفروع')}</h3>
      {c.shops.map((s) => <div key={s.id} className="between"><span>{t(s.name)}</span><span className="num small">{fmt(s.pnl.income, d)} {t('· ربح')} <b>{fmt(s.pnl.profit, d)}</b></span></div>)}
      <hr /><div className="between receipt-total"><b>{t('الإجمالي')}</b><span className="num">{fmt(c.income, d)} {t('· ربح')} <b>{fmt(c.profit, d)}</b></span></div></section>
  );
}

// ============================================================ الإعدادات
export function AccSettingsBox({ shopId, o, onChange }: { shopId: string; o: Overview; onChange: () => void }) {
  const t = useT();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [accName, setAccName] = useState('');
  const [accKind, setAccKind] = useState('custom');
  const [opening, setOpening] = useState('');
  const [catName, setCatName] = useState('');
  const chain = o.tier === 1;
  const [st, setSt] = useState<AccSettings>(o.settings);
  const run = async (fn: () => Promise<unknown>, ok = 'اتحفظ.') => { setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); onChange(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } };
  // the owner's cards in «التقارير» (AccReportCards); each barber and the services now show there for everyone
  const CARDS: [string, string][] = [['pnl', 'الربح والخسارة'], ['cashflow', 'حركة الحسابات'], ['expenses', 'المصاريف'], ['customers', 'الزباين']];
  return (
    <div className="grid gap-3">
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="wallet" size={18} />{t('الحسابات (الخزنة والمحافظ)')}</h3>
        {o.accounts.map((a: Account) => (
          <div key={a.id} className="between"><span>{t(a.name)} <span className="muted small">· {t(KIND_NAME[a.kind])}{a.pay_method ? t(' · بيستقبل {v0}', { v0: payLabel(a.pay_method) }) : ''}</span></span>
            <button className={`chip${a.active ? ' on' : ''}`} onClick={() => run(() => call('acc_account_save', { p_shop: shopId, p_id: a.id, p_name: a.name, p_kind: a.kind, p_active: !a.active }))}>{a.active ? t('شغّال') : t('واقف')}</button></div>
        ))}
        <div className="two-inputs">
          <input className="input" maxLength={40} value={accName} onChange={(e) => setAccName(e.target.value)} placeholder={t('حساب جديد (مثلاً: خزنة البيت)')} aria-label={t('حساب جديد (مثلاً: خزنة البيت)')} />
          <select className="input" aria-label={t('نوع الحساب')} value={accKind} onChange={(e) => setAccKind(e.target.value)}>{Object.entries(KIND_NAME).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select>
        </div>
        <input className="input num" dir="ltr" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder={t('الرصيد اللي فيه دلوقتي (اختياري)')} aria-label={t('الرصيد اللي فيه دلوقتي (اختياري)')} />
        <button className="btn sm" disabled={accName.trim().length < 2} onClick={() => run(() => call('acc_account_save', { p_shop: shopId, p_id: null, p_name: accName, p_kind: accKind, p_active: true, p_opening: num(opening) || 0 }).then(() => { setAccName(''); setOpening(''); }))}>{t('ضيف حساب')}</button>
      </section>
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="receipt" size={18} />{t('أنواع المصاريف')}</h3>
        <div className="chips">{o.categories.map((c) => (
          <button key={c.key} className={`chip${c.active ? ' on' : ''}`} onClick={() => run(() => call('acc_category_save', { p_shop: shopId, p_key: c.key, p_name: c.name, p_active: !c.active }))}>{t(c.name)}</button>))}</div>
        <span className="muted small">{t('دوس على النوع عشان توقفه أو تشغّله.')}</span>
        <div className="two-inputs">
          <input className="input" maxLength={30} value={catName} onChange={(e) => setCatName(e.target.value)} placeholder={t('نوع جديد (مثلاً: إعلانات)')} aria-label={t('نوع جديد (مثلاً: إعلانات)')} />
          <button className="btn sm" disabled={catName.trim().length < 2} onClick={() => run(() => call('acc_category_save', { p_shop: shopId, p_key: null, p_name: catName }).then(() => setCatName('')))}>{t('ضيف')}</button>
        </div>
      </section>
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="sliders" size={18} />{t('الفاتورة والتقارير')} {chain ? '' : t('· باقة «بيزنس»')}</h3>
        <fieldset disabled={!chain} className="grid gap-2 acc-fieldset">
          <div className="two-inputs">
            <label className="field"><span className="small muted">{t('رسوم خدمة %')}</span><input className="input num" dir="ltr" inputMode="decimal" value={String(st.service_pct)} onChange={(e) => setSt({ ...st, service_pct: num(e.target.value) || 0 })} /></label>
          </div>
          <span className="muted small">{t('صفر = مقفولة. لو حطيت نسبة، الكاشير بيضيفها لوحده على الفاتورة.')}</span>
          <label className="field"><span className="small muted">{t('سطر أول الفاتورة')}</span><input className="input" maxLength={120} value={st.receipt_header} onChange={(e) => setSt({ ...st, receipt_header: e.target.value })} placeholder={t('مثلاً: سجل تجاري 12345')} /></label>
          <label className="field"><span className="small muted">{t('الكسور في الأرقام')}</span>
            <select className="input" value={st.decimals} onChange={(e) => setSt({ ...st, decimals: Number(e.target.value) })}><option value={0}>{t('من غير كسور')}</option><option value={1}>{t('رقم واحد')}</option><option value={2}>{t('رقمين (قروش)')}</option></select></label>
          <span className="small muted">{t('الكروت اللي تظهر في التقارير:')}</span>
          <div className="chips">{CARDS.map(([k, l]) => { const on = !st.hide_cards.includes(k); return (
            <button key={k} type="button" className={`chip${on ? ' on' : ''}`} onClick={() => setSt({ ...st, hide_cards: on ? [...st.hide_cards, k] : st.hide_cards.filter((x) => x !== k) })}>{l}</button>); })}</div>
          <button className="btn sm" onClick={() => run(() => call('acc_settings_set', { p_shop: shopId, p_tax: 0,   /* no taxes for now: these aren't tax invoices (owner's master plan, C-14) */ p_service: st.service_pct, p_decimals: st.decimals, p_header: st.receipt_header, p_hide_cards: st.hide_cards }))}>{t('احفظ')}</button>
        </fieldset>
      </section>
      <ReceiptLookBox shopId={shopId} />
      <DiscountBox shopId={shopId} />
      <PeriodsBox shopId={shopId} />
    </div>
  );
}
