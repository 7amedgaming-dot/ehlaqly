'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { AccReportCards } from './Accounts';
import { SOURCES } from '@/lib/receipt-source';
import { cairoDay, money, n, payLabel } from './pos-lib';
import { reportInsights } from './report-insights';

export type Sales = {
  invoices: number; total: number; discount: number; average: number; voided: number;
  by_kind: { service: number; product: number; drink: number; custom?: number };
  by_pay: Record<string, { n: number; amount: number }>;
  by_day: { day: string; n: number; amount: number }[];
  top_services: { name: string; n: number; amount: number }[];
  top_products: { name: string; kind: string; n: number; amount: number }[];
};
/** shop_report: invoices + finished bookings without one (the shop's whole work), and where customers came from. */
type People = {
  customers: number; income: number; no_shows: number; app_bookings: number;
  by_barber: { barber: string; n: number; amount: number }[];
  by_source: Record<string, { n: number; amount: number }>;
  by_day: { day: string; n: number; amount: number }[];
  top: { name: string; n: number }[];
};
type Range = 'today' | 'week' | 'month' | 'last' | 'year';
const RANGES: [Range, string][] = [['today', 'النهارده'], ['week', 'آخر 7 أيام'], ['month', 'الشهر ده'], ['last', 'الشهر اللي فات'], ['year', 'السنة دي']];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function span(r: Range) {
  const to = cairoDay();
  const d = new Date(to + 'T12:00:00');
  if (r === 'today') return { from: to, to };
  if (r === 'week') { d.setDate(d.getDate() - 6); return { from: ymd(d), to }; }
  if (r === 'month') return { from: to.slice(0, 8) + '01', to };
  if (r === 'year') return { from: to.slice(0, 5) + '01-01', to };
  const first = new Date(to.slice(0, 8) + '01T12:00:00'); first.setMonth(first.getMonth() - 1);
  const last = new Date(to.slice(0, 8) + '01T12:00:00'); last.setDate(0);
  return { from: ymd(first), to: ymd(last) };
}

/**
 * «التقارير»: the shop's one report, for one range. Before, the same numbers were in three places
 * (المبيعات, الزباين والمصاريف, الحسابات ← التقارير). Here each number shows once:
 *  - the shop's work: income (invoices + finished bookings without one), customers, bookings from احلقلي, no-shows,
 *    each day, where customers came from, each barber, the most requested work;
 *  - from the invoices: what the money came from, payment methods, the products sold, discounts;
 *  - the owner only: profit and loss and the money accounts (AccReportCards, from «الحسابات»).
 */
export default function Reports({ shopId, owner }: { shopId: string; owner: boolean }) {
  const t = useT();
  const tr = useT();
  const [r, setR] = useState<Range>('today');
  const { from, to } = useMemo(() => span(r), [r]);
  const [sales, setSales] = useState<Sales | null>(null);
  const [people, setPeople] = useState<People | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setErr(null); setSales(null); setPeople(null);
    call<Sales>('shop_sales_report', { p_shop: shopId, p_from: from, p_to: to }).then(setSales).catch((e) => setErr((e as Error).message));
    call<People>('shop_report', { p_shop: shopId, p_from: from, p_to: to }).then(setPeople).catch((e) => setErr((e as Error).message));
  }, [shopId, from, to]);

  const kinds = sales ? ([['service', 'خدمات', 'scissors'], ['product', 'منتجات', 'store'], ['drink', 'مشروبات', 'drop'], ['custom', 'تاني', 'plus']] as const)
    .filter(([k]) => k !== 'custom' || (sales.by_kind.custom ?? 0) > 0) : [];
  const kindSum = sales ? sales.by_kind.service + sales.by_kind.product + sales.by_kind.drink + (sales.by_kind.custom ?? 0) : 0;
  const maxDay = Math.max(1, ...(people?.by_day ?? []).map((d) => d.amount));
  const avg = people && people.customers ? Math.round(people.income / people.customers) : 0;
  const insights = people ? reportInsights(people) : [];

  return (
    <div className="grid gap-3" id="print-report">
      <h2 className="desk-h"><Icon name="chart" size={22} />{t('التقارير')}</h2>
      <div className="range-seg no-print" role="tablist">
        {RANGES.map(([k, l]) => <button key={k} role="tab" aria-selected={r === k} className={r === k ? 'on' : ''} onClick={() => setR(k)}>{t(l)}</button>)}
      </div>
      {err && <p className="err">{err}</p>}
      {!people || !sales ? !err && <div className="empty">{t('بنحسب...')}</div> : (
        <>
          {insights.length > 0 && (
            <section className="card grid gap-2" aria-labelledby="report-insights-title">
              <h3 className="desk-h" id="report-insights-title"><Icon name="chart" size={20} />{t('خطوات مقترحة من أرقامك')}</h3>
              {insights.map((item) => (
                <p className="small" key={item.kind} style={{ margin: 0 }}>
                  {item.kind === 'share-booking-link' && t('عندك {count} زبون في الفترة دي من غير حجوزات على احلقلي. شارك رابط أو QR المحل عشان تسهّل الحجز.', { count: n(item.value) })}
                  {item.kind === 'share-booking-results' && t('استقبلت {count} حجز من احلقلي في الفترة دي. استمر في مشاركة رابط المحل مع زباينك.', { count: n(item.value) })}
                  {item.kind === 'review-no-shows' && t('سجّلت {count} حالة عدم حضور في الفترة دي. راجع مواعيدها من الطلبات وخدها في اعتبارك عند تنظيم يومك.', { count: n(item.value) })}
                </p>
              ))}
              {insights.some((item) => item.kind === 'share-booking-link') && (
                <span className="muted small">{t('تقدر تفتح QR ومشاركة رابط المحل من تبويب المحل.')}</span>
              )}
            </section>
          )}
          <div className="kpi-grid">
            <div className="kpi"><Icon name="cash" size={22} /><b className="num">{n(people.income)}</b><span>{t('جنيه دخل')}</span></div>
            <div className="kpi"><Icon name="users" size={22} /><b className="num">{n(people.customers)}</b><span>{t('زبون')}</span></div>
            <div className="kpi"><Icon name="receipt" size={22} /><b className="num">{n(avg)}</b><span>{t('متوسط الزبون')}</span></div>
            <div className="kpi"><Icon name="phone" size={22} /><b className="num">{n(people.app_bookings)}</b><span>{t('حجز من احلقلي')}</span></div>
            <div className="kpi"><Icon name="ticket" size={22} /><b className="num">{n(sales.invoices)}</b><span>{t('فاتورة')}</span></div>
            <div className="kpi"><Icon name="gift" size={22} /><b className="num">{n(sales.discount)}</b><span>{t('جنيه خصومات')}</span></div>
            <div className={`kpi${people.no_shows ? ' warn' : ''}`}><Icon name="alert" size={22} /><b className="num">{n(people.no_shows)}</b><span>{t('حجز مجاش')}</span></div>
          </div>

          {r !== 'today' && people.by_day.length > 0 && (
            <section className="card grid gap-2">
              <h3 className="desk-h"><Icon name="chart" size={20} />{t('الدخل كل يوم')}</h3>
              <div className="day-bars" tabIndex={0}>
                {people.by_day.map((d) => (
                  <div key={d.day} className="day-bar" title={t('{n} زبون · {amount} ج', { n: d.n, amount: d.amount })}>
                    <span className="num small">{n(d.amount)}</span>
                    <i style={{ height: `${Math.max(6, (d.amount / maxDay) * 100)}%` }} />
                    <span className="small muted num">{new Date(d.day + 'T12:00:00').toLocaleDateString(uiLocale(), { day: 'numeric', month: 'numeric' })}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card grid gap-2">
            <h3 className="desk-h"><Icon name="pin" size={20} />{t('الزباين جم منين')}</h3>
            {SOURCES.filter((s) => s.key !== 'home' || people.by_source.home).map((s) => {
              const v = people.by_source[s.key];
              const pct = people.customers ? Math.round(((v?.n ?? 0) / people.customers) * 100) : 0;
              return (
                <div key={s.key} className="bar-row">
                  <span className="bar-label"><Icon name={s.icon} size={18} />{t(s.label)}</span>
                  <span className="bar"><i style={{ width: `${pct}%` }} /></span>
                  <span className="num small">{n(v?.n ?? 0)} · {n(v?.amount ?? 0)} {t('ج')}</span>
                </div>
              );
            })}
          </section>

          {people.by_barber.length > 0 && (
            <section className="card grid gap-2">
              <h3 className="desk-h"><Icon name="users" size={20} />{t('كل حلاق')}</h3>
              {people.by_barber.map((b) => <div key={b.barber} className="between"><span>{b.barber}</span><span className="num small">{n(b.n)} {t('زبون ·')} <b>{money(b.amount)}</b></span></div>)}
            </section>
          )}

          {people.top.length > 0 && (
            <section className="card grid gap-2">
              <h3 className="desk-h"><Icon name="scissors" size={20} />{t('أكتر شغل اتطلب')}</h3>
              {people.top.map((t, i) => <div key={t.name} className="between"><span>{n(i + 1)}. {tr(t.name)}</span><b className="num">{n(t.n)} {tr('مرة')}</b></div>)}
            </section>
          )}

          {sales.invoices > 0 && (
            <section className="card grid gap-2">
              <h3 className="desk-h"><Icon name="receipt" size={20} />{t('من الفواتير: الدخل من إيه')}</h3>
              {kinds.map(([k, l, i]) => {
                const v = sales.by_kind[k] ?? 0;
                return (
                  <div key={k} className="bar-row">
                    <span className="bar-label"><Icon name={i} size={18} />{l}</span>
                    <span className="bar"><i style={{ width: `${kindSum ? Math.round((v / kindSum) * 100) : 0}%` }} /></span>
                    <span className="num small">{money(v)}</span>
                  </div>
                );
              })}
              {Object.keys(sales.by_pay).length > 0 && <hr />}
              {Object.entries(sales.by_pay).sort((a, b) => b[1].amount - a[1].amount).map(([k, v]) => (
                <div key={k} className="between"><span><Icon name="wallet" size={16} /> {payLabel(k)}</span><span className="num small">{n(v.n)} {t('فاتورة ·')} <b>{money(v.amount)}</b></span></div>
              ))}
            </section>
          )}

          {sales.top_products.length > 0 && (
            <section className="card grid gap-2">
              <h3 className="desk-h"><Icon name="store" size={20} />{t('أكتر منتجات ومشروبات')}</h3>
              {sales.top_products.map((t, i) => <div key={t.name + t.kind} className="between"><span>{n(i + 1)}. {tr(t.name)}</span><span className="num small">{n(t.n)} · <b>{money(t.amount)}</b></span></div>)}
            </section>
          )}

          {owner && <AccReportCards shopId={shopId} from={from} to={to} yearly={r === 'year'} />}

          {sales.voided > 0 && <span className="muted small">{n(sales.voided)} {t('فاتورة اتلغت ومش محسوبة.')}</span>}
          {!people.customers && !sales.invoices && <div className="empty">{t('مفيش شغل متسجل في المدة دي. كل بيعة من «بيع» وكل حجز بيخلص بيظهر هنا.')}</div>}
        </>
      )}
    </div>
  );
}
