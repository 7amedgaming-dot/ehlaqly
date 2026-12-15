'use client';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import { useLive } from '@/lib/live';
import { money, n } from './pos-lib';
import type { Go } from './Dashboard';

type Today = { bookings: number; served: number; sales: { total: number } };

/**
 * Owner's request 2026-12-08: the first screen sums up everything at a glance (requests, queue, chairs,
 * bookings, today's customers and sales); a tap opens the section. Money only for who may see it.
 */
type HomeSummaryProps = {
  shopId: string; requests: number; queue: number | null; free: number; chairs: number; confirmed: number;
  showMoney: boolean; show: (k: Go) => boolean; onGo: (k: Go) => void;
  /** Count of the desk's own successful actions (accept, finish…): each one reloads the numbers (B-06). */
  acted?: number;
};

export default function HomeSummary({ shopId, acted = 0, ...props }: HomeSummaryProps) {
  const [d, setD] = useState<Today | null>(null);
  const load = useCallback(() => call<Today>('shop_dashboard', { p_shop: shopId }).then(setD).catch(() => setD(null)), [shopId]);
  useLive(load, [{ table: 'tickets', filter: `shop_id=eq.${shopId}` }], 60000);
  // B-06: reload after the desk's own action too, not only on a realtime event (0 = just opened: useLive loads)
  useEffect(() => { if (acted) void load(); }, [acted, load]);
  return <HomeSummaryView {...props} d={d} />;
}

/** Actual desk summary, without a live query. */
export function HomeSummaryView({ requests, queue, free, chairs, confirmed, showMoney, show, onGo, d }: Omit<HomeSummaryProps, 'shopId' | 'acted'> & { d: Today | null }) {
  const t = useT();
  const tile = (k: Go | null, icon: string, value: string, label: string, warn = false) => {
    const body = <><Icon name={icon} size={22} /><b className="num">{value}</b><span>{label}</span></>;
    return k && show(k) ? <button key={label} className={`kpi${warn ? ' warn' : ''}`} onClick={() => onGo(k)}>{body}</button>
      : <div key={label} className="kpi">{body}</div>;
  };
  return (
    <section className="card grid gap-2" aria-labelledby="home-summary-title">
      <h2 className="desk-h" id="home-summary-title"><Icon name="chart" size={22} />{t('ملخص النهارده')}</h2>
      <div className="dash-kpis">
        {tile('requests', 'bell', n(requests), t('طلب مستني ردك'), requests > 0)}
        {queue != null && tile('queue', 'users', n(queue), t('في الدور'))}
        {queue != null && tile('queue', 'chair', `${n(free)}/${n(chairs)}`, t('كرسي فاضي'))}
        {tile('requests', 'calendar', n(d?.bookings ?? confirmed), t('حجز النهارده'))}
        {d && tile(null, 'check', n(d.served), t('زبون خلص'))}
        {d && showMoney && tile(show('report') ? 'report' : null, 'cash', money(d.sales.total), t('مبيعات النهارده'))}
      </div>
    </section>
  );
}
