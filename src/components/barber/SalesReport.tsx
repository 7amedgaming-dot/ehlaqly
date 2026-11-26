'use client';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import ShopReport from './ShopReport';
import { cairoDay, money, n, payLabel } from './pos-lib';

export type Sales = {
  invoices: number; total: number; discount: number; average: number; voided: number;
  by_kind: { service: number; product: number; drink: number; custom?: number };
  by_pay: Record<string, { n: number; amount: number }>;
  by_day: { day: string; n: number; amount: number }[];
  top_services: { name: string; n: number; amount: number }[];
  top_products: { name: string; kind: string; n: number; amount: number }[];
};
type Range = 'today' | 'week' | 'month';
function range(r: Range) {
  const to = cairoDay();
  const d = new Date(to + 'T12:00:00');
  if (r === 'week') d.setDate(d.getDate() - 6);
  if (r === 'month') d.setDate(1);
  const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from, to };
}

/** التقرير: sales from real invoices (default) or the older view of customers and where they came from. */
export default function Reports({ shopId, owner }: { shopId: string; owner: boolean }) {
  const translate = useT();
  const [view, setView] = useState<'sales' | 'people'>('sales');
  return (
    <div className="grid gap-3">
      <div className="seg two">
        <button className={`seg-btn${view === 'sales' ? ' on' : ''}`} onClick={() => setView('sales')}><Icon name="cash" size={22} />{translate('المبيعات')}</button>
        <button className={`seg-btn${view === 'people' ? ' on' : ''}`} onClick={() => setView('people')}><Icon name="users" size={22} />{translate('الزباين والمصاريف')}</button>
      </div>
      {view === 'sales' ? <SalesReport shopId={shopId} /> : <ShopReport shopId={shopId} owner={owner} />}
    </div>
  );
}

function SalesReport({ shopId }: { shopId: string }) {
  const translate = useT();
  const [r, setR] = useState<Range>('today');
  const [data, setData] = useState<Sales | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setErr(null); setData(null);
    const { from, to } = range(r);
    call<Sales>('shop_sales_report', { p_shop: shopId, p_from: from, p_to: to }).then(setData).catch((e) => setErr((e as Error).message));
  }, [shopId, r]);
  // «تاني» (custom lines) only shows when there is some
  const kinds = data ? ([['service', 'خدمات', 'scissors'], ['product', 'منتجات', 'store'], ['drink', 'مشروبات', 'drop'], ['custom', 'تاني', 'plus']] as const)
    .filter(([k]) => k !== 'custom' || (data.by_kind.custom ?? 0) > 0) : [];
  const kindSum = data ? data.by_kind.service + data.by_kind.product + data.by_kind.drink + (data.by_kind.custom ?? 0) : 0;
  const maxDay = Math.max(1, ...(data?.by_day ?? []).map((d) => d.amount));
  return (
    <div className="grid gap-3">
      <div className="range-seg" role="tablist">
        {([['today', 'النهارده'], ['week', 'آخر 7 أيام'], ['month', 'الشهر ده']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={r === k} className={r === k ? 'on' : ''} onClick={() => setR(k)}>{l}</button>
        ))}
      </div>
      {err && <p className="err">{err}</p>}
      {!data ? !err && <div className="empty">{translate('بنحسب...')}</div> : (
        <>
          <div className="kpi-grid">
            <div className="kpi"><Icon name="cash" size={22} /><b className="num">{n(data.total)}</b><span>{translate('جنيه مبيعات')}</span></div>
            <div className="kpi"><Icon name="receipt" size={22} /><b className="num">{n(data.invoices)}</b><span>{translate('فاتورة')}</span></div>
            <div className="kpi"><Icon name="chart" size={22} /><b className="num">{n(data.average)}</b><span>{translate('متوسط الفاتورة')}</span></div>
            <div className="kpi"><Icon name="gift" size={22} /><b className="num">{n(data.discount)}</b><span>{translate('جنيه خصومات')}</span></div>
          </div>
          <section className="card grid gap-2">
            <h2 className="desk-h"><Icon name="chart" size={20} />{translate('الدخل من إيه')}</h2>
            {kinds.map(([k, l, i]) => {
              const v = data.by_kind[k] ?? 0;
              return (
                <div key={k} className="bar-row">
                  <span className="bar-label"><Icon name={i} size={18} />{l}</span>
                  <span className="bar"><i style={{ width: `${kindSum ? Math.round((v / kindSum) * 100) : 0}%` }} /></span>
                  <span className="num small">{money(v)}</span>
                </div>
              );
            })}
          </section>
          {Object.keys(data.by_pay).length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="wallet" size={20} />{translate('طرق الدفع')}</h2>
              {Object.entries(data.by_pay).sort((a, b) => b[1].amount - a[1].amount).map(([k, v]) => (
                <div key={k} className="between"><span>{payLabel(k)}</span><span className="num small">{n(v.n)} فاتورة · <b>{money(v.amount)}</b></span></div>
              ))}
            </section>
          )}
          {r !== 'today' && data.by_day.length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="chart" size={20} />{translate('كل يوم')}</h2>
              <div className="day-bars">
                {data.by_day.map((d) => (
                  <div key={d.day} className="day-bar" title={`${d.n} فاتورة · ${d.amount} ج`}>
                    <span className="num small">{n(d.amount)}</span>
                    <i style={{ height: `${Math.max(6, (d.amount / maxDay) * 100)}%` }} />
                    <span className="small muted num">{new Date(d.day + 'T12:00:00').toLocaleDateString('ar-EG', { day: 'numeric', month: 'numeric' })}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {data.top_services.length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="scissors" size={20} />{translate('أكتر خدمات')}</h2>
              {data.top_services.map((t, i) => <div key={t.name} className="between"><span>{n(i + 1)}. {t.name}</span><span className="num small">{n(t.n)} مرة · <b>{money(t.amount)}</b></span></div>)}
            </section>
          )}
          {data.top_products.length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="store" size={20} />{translate('أكتر منتجات ومشروبات')}</h2>
              {data.top_products.map((t, i) => <div key={t.name + t.kind} className="between"><span>{n(i + 1)}. {t.name}</span><span className="num small">{n(t.n)} · <b>{money(t.amount)}</b></span></div>)}
            </section>
          )}
          {data.voided > 0 && <span className="muted small">{n(data.voided)} فاتورة اتلغت ومش محسوبة.</span>}
          {!data.invoices && <div className="empty">{translate('مفيش فواتير في المدة دي. كل بيعة من «بيع» بتظهر هنا.')}</div>}
        </>
      )}
    </div>
  );
}
