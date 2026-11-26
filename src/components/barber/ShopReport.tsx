'use client';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { SOURCES } from './ReceiptDesk';
import { ExpensesPanel, catLabel } from './ShopTools';

type Report = {
  customers: number; income: number; no_shows: number; app_bookings: number;
  expenses: number | null; profit: number | null; expense_by_category: Record<string, number> | null;
  by_barber: { barber: string; n: number; amount: number }[];
  by_source: Record<string, { n: number; amount: number }>;
  by_day: { day: string; n: number; amount: number }[];
  top: { name: string; n: number }[];
};
type Range = 'today' | 'week' | 'month';
const cairoToday = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function range(r: Range) {
  const to = cairoToday(); const from = new Date(to);
  if (r === 'week') from.setDate(to.getDate() - 6);
  if (r === 'month') from.setDate(1);
  return { from: iso(from), to: iso(to) };
}
const n = (x: number) => x.toLocaleString('ar-EG');

/** The shop's numbers: customers, income, where customers came from, busiest days and top work. */
export default function ShopReport({ shopId, owner = false }: { shopId: string; owner?: boolean }) {
  const translate = useT();
  const [r, setR] = useState<Range>('today');
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setErr(null);
    const { from, to } = range(r);
    call<Report>('shop_report', { p_shop: shopId, p_from: from, p_to: to }).then(setData).catch((e) => setErr((e as Error).message));
  }, [shopId, r, tick]);
  const maxDay = Math.max(1, ...(data?.by_day ?? []).map((d) => d.amount));
  const avg = data && data.customers ? Math.round(data.income / data.customers) : 0;

  return (
    <div className="grid gap-3">
      <div className="range-seg" role="tablist">
        {([['today', 'النهارده'], ['week', 'آخر 7 أيام'], ['month', 'الشهر ده']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={r === k} className={r === k ? 'on' : ''} onClick={() => setR(k)}>{l}</button>
        ))}
      </div>
      {err && <p className="err">{err}</p>}
      {!data ? <div className="empty">{translate('بنحسب...')}</div> : (
        <>
          <div className="kpi-grid">
            <div className="kpi"><Icon name="users" size={22} /><b className="num">{n(data.customers)}</b><span>{translate('زبون')}</span></div>
            <div className="kpi"><Icon name="cash" size={22} /><b className="num">{n(data.income)}</b><span>جنيه دخل</span></div>
            <div className="kpi"><Icon name="receipt" size={22} /><b className="num">{n(avg)}</b><span>متوسط الزبون</span></div>
            <div className="kpi"><Icon name="phone" size={22} /><b className="num">{n(data.app_bookings)}</b><span>{translate('حجز من احلقلي')}</span></div>
            {data.profit != null && <div className={`kpi${data.profit < 0 ? ' warn' : ''}`}><Icon name="chart" size={22} /><b className="num">{n(data.profit)}</b><span>جنيه ربح (بعد المصاريف)</span></div>}
            {data.expenses != null && <div className="kpi"><Icon name="wallet" size={22} /><b className="num">{n(data.expenses)}</b><span>جنيه مصاريف</span></div>}
            <div className={`kpi${data.no_shows ? ' warn' : ''}`}><Icon name="alert" size={22} /><b className="num">{n(data.no_shows)}</b><span>حجز مجاش</span></div>
          </div>

          <section className="card grid gap-2">
            <h2 className="desk-h"><Icon name="pin" size={20} />الزباين جم منين</h2>
            {SOURCES.map((s) => {
              const v = data.by_source[s.key];
              const pct = data.customers ? Math.round(((v?.n ?? 0) / data.customers) * 100) : 0;
              return (
                <div key={s.key} className="bar-row">
                  <span className="bar-label"><Icon name={s.icon} size={18} />{s.label}</span>
                  <span className="bar"><i style={{ width: `${pct}%` }} /></span>
                  <span className="num small">{n(v?.n ?? 0)} · {n(v?.amount ?? 0)}{' '}{translate('ج')}</span>
                </div>
              );
            })}
          </section>

          {r !== 'today' && data.by_day.length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="chart" size={20} />الدخل كل يوم</h2>
              <div className="day-bars">
                {data.by_day.map((d) => (
                  <div key={d.day} className="day-bar" title={`${d.n} زبون · ${d.amount} ج`}>
                    <span className="num small">{n(d.amount)}</span>
                    <i style={{ height: `${Math.max(6, (d.amount / maxDay) * 100)}%` }} />
                    <span className="small muted num">{new Date(d.day + 'T12:00:00').toLocaleDateString('ar-EG', { day: 'numeric', month: 'numeric' })}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {data.by_barber.length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="users" size={20} />{translate('كل حلاق')}</h2>
              {data.by_barber.map((b) => <div key={b.barber} className="between"><span>{b.barber}</span><span className="num small">{n(b.n)} زبون · <b>{n(b.amount)}{' '}{translate('ج')}</b></span></div>)}
            </section>
          )}

          {data.expense_by_category && Object.keys(data.expense_by_category).length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="wallet" size={20} />المصاريف حسب النوع</h2>
              {Object.entries(data.expense_by_category).map(([k, v]) => <div key={k} className="between"><span>{catLabel(k)}</span><b className="num">{n(v)}{' '}{translate('ج')}</b></div>)}
            </section>
          )}

          {data.top.length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="star" size={20} />أكتر شغل اتطلب</h2>
              {data.top.map((t, i) => <div key={t.name} className="between"><span>{i + 1}. {t.name}</span><b className="num">{n(t.n)}{' '}{translate('مرة')}</b></div>)}
            </section>
          )}
          {owner && <ExpensesPanel shopId={shopId} from={range(r).from} to={range(r).to} onChange={() => setTick((x) => x + 1)} />}
          {!data.customers && <div className="empty">مفيش زباين متسجلين في المدة دي. سجّل كل زبون من «فاتورة».</div>}
        </>
      )}
    </div>
  );
}
