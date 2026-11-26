'use client';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { useLive } from '@/lib/live';
import { svcList } from '@/lib/catalog';
import type { Sales } from './SalesReport';
import { money, n, type Prefill } from './pos-lib';

type Dash = {
  day: string; sales: Sales; bookings: number; served: number; waiting: number; requests: number; free_slots: number; next_free: string | null;
  upcoming: { id: string; name: string; at: string; scheduled: boolean; status: string; no: number; services: string[]; price: number }[];
  unbilled: { id: string; name: string; at: string; no: number; phone: string | null; services: string[]; price: number }[];
  low_stock: { id: string; name: string; stock: number; kind: string }[];
};
export type Go = 'pos' | 'requests' | 'queue' | 'home' | 'report' | 'invoices' | 'customers' | 'services' | 'products' | 'drinks' | 'shop' | 'custom' | 'accounts';
const hm = (iso: string) => new Date(iso).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/** الرئيسية: today in numbers, what is next, and one tap to every section. */
export default function Dashboard({ shopId, simple, onGo, onBill, show = () => true, chain = false }: {
  shopId: string; simple: boolean; onGo: (t: Go) => void; onBill: (p: Prefill) => void; show?: (k: Go) => boolean; chain?: boolean;
}) {
  const translate = useT();
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<Dash>('shop_dashboard', { p_shop: shopId }).then((x) => { setD(x); setErr(null); }).catch((e) => setErr((e as Error).message)), [shopId]);
  useLive(load, [{ table: 'tickets', filter: `shop_id=eq.${shopId}` }], 60000);

  const all: { k: Go; label: string; icon: string }[] = [
    { k: 'pos', label: 'بيع', icon: 'receipt' },
    { k: 'requests', label: 'الطلبات', icon: 'bell' },
    { k: 'queue', label: 'الدور والكراسي', icon: 'chair' },
    { k: 'home', label: 'حلاقة في البيت', icon: 'home' },
    { k: 'invoices', label: 'الفواتير', icon: 'ticket' },
    { k: 'customers', label: 'الزباين', icon: 'users' },
    { k: 'accounts', label: 'الحسابات', icon: 'wallet' },
    { k: 'report', label: 'التقارير', icon: 'chart' },
    { k: 'services', label: 'الخدمات', icon: 'scissors' },
    { k: 'products', label: 'المنتجات', icon: 'store' },
    { k: 'drinks', label: 'المشروبات', icon: 'drop' },
    ...(chain ? [{ k: 'custom' as Go, label: 'تخصيص', icon: 'sliders' }] : []),
    { k: 'shop', label: 'إعدادات المحل', icon: 'gear' },
  ];
  const tiles = all.filter((t) => show(t.k));
  const s = d?.sales;
  return (
    <div className="grid gap-3">
      {err && <p className="err">{err}</p>}
      <button className="btn lg dash-sell" onClick={() => onGo('pos')}><Icon name="receipt" size={24} />{translate('بيعة جديدة')}</button>
      {!d ? <div className="empty">{translate('بنحمّل النهارده...')}</div> : (
        <>
          <div className="dash-kpis">
            <button className="kpi big" onClick={() => onGo('report')}><Icon name="cash" size={22} /><b className="num">{n(s!.total)}</b><span>{translate('جنيه مبيعات النهارده')}</span></button>
            <button className="kpi" onClick={() => onGo('invoices')}><Icon name="users" size={22} /><b className="num">{n(d.served)}</b><span>{translate('زبون خلص')}</span></button>
            <button className="kpi" onClick={() => onGo('requests')}><Icon name="calendar" size={22} /><b className="num">{n(d.bookings)}</b><span>{translate('حجز النهارده')}</span></button>
            <div className="kpi"><Icon name="scissors" size={22} /><b className="num">{n(s!.by_kind.service)}</b><span>{translate('جنيه خدمات')}</span></div>
            <div className="kpi"><Icon name="store" size={22} /><b className="num">{n(s!.by_kind.product)}</b><span>{translate('جنيه منتجات')}</span></div>
            <div className="kpi"><Icon name="drop" size={22} /><b className="num">{n(s!.by_kind.drink)}</b><span>{translate('جنيه مشروبات')}</span></div>
            <div className="kpi"><Icon name="clock" size={22} /><b className="num">{n(d.free_slots)}</b><span>{d.next_free ? `مكان فاضي · أقربهم ${hm(d.next_free)}` : 'مكان فاضي النهارده'}</span></div>
            {d.requests > 0 && <button className="kpi warn" onClick={() => onGo('requests')}><Icon name="bell" size={22} /><b className="num">{n(d.requests)}</b><span>{translate('طلب مستني ردك')}</span></button>}
          </div>

          {d.low_stock.length > 0 && (
            <button className="note warn dash-note" onClick={() => onGo(d.low_stock[0].kind === 'drink' ? 'drinks' : 'products')}>
              <Icon name="alert" size={18} /><span>{translate('قرب يخلص:')}{' '}{d.low_stock.slice(0, 4).map((i) => `${i.name} (${n(i.stock)})`).join('، ')}</span></button>
          )}

          {d.unbilled.length > 0 && (
            <section className="grid gap-2">
              <h2 className="desk-h"><Icon name="receipt" size={20} />{translate('خلصوا ومحتاجين فاتورة')}</h2>
              {d.unbilled.map((t) => (
                <button key={t.id} className="qitem receipt-row" onClick={() => onBill({ ticketId: t.id, name: t.name, phone: t.phone, services: t.services, total: t.price })}>
                  <span className="qno num">#{t.no}</span>
                  <div className="qmain"><b>{t.name || 'زبون'}</b>{svcList(t.services)} · {hm(t.at)}</div>
                  <span className="pill app">{translate('احسب')}</span>
                </button>
              ))}
            </section>
          )}

          <section className="grid gap-2">
            <h2 className="desk-h"><Icon name="clock" size={20} />{translate('الجاي (')}{n(d.upcoming.length)})</h2>
            {!d.upcoming.length ? <div className="empty-ico"><Icon name="calendar" size={36} /><span>{translate('مفيش حجوزات جاية النهارده.')}</span></div> : d.upcoming.map((t) => (
              <button key={t.id} className="qitem receipt-row" onClick={() => onGo(simple || t.status === 'booked' ? 'requests' : 'queue')}>
                <span className="qno num">{t.scheduled ? hm(t.at) : `#${t.no}`}</span>
                <div className="qmain"><b>{t.name || 'زبون'}</b>{svcList(t.services)}</div>
                <span className={`pill ${t.status === 'serving' ? 'busy' : t.status === 'booked' ? 'app' : 'ok'}`}>
                  {t.status === 'serving' ? 'بيحلق' : t.status === 'booked' ? 'ميعاد' : t.status === 'called' ? 'اتنادى' : 'في الدور'}</span>
              </button>
            ))}
          </section>
        </>
      )}
      <section className="grid gap-2">
        <h2 className="desk-h"><Icon name="sliders" size={20} />{translate('كل الأقسام')}</h2>
        <div className="dash-tiles">
          {tiles.map((t) => <button key={t.k} className="dash-tile" onClick={() => onGo(t.k)}><Icon name={t.icon} size={26} /><span>{t.label}</span></button>)}
        </div>
      </section>
      {s && s.invoices > 0 && <span className="muted small" style={{ textAlign: 'center' }}>{n(s.invoices)}{' '}{translate('فاتورة النهارده · متوسط')}{' '}{money(s.average)}</span>}
    </div>
  );
}
