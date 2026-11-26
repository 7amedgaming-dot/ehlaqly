'use client';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { cairoDay } from './pos-lib';

type R = { customers: number; income: number; app_bookings: number; no_shows: number };
const n = (x: number) => x.toLocaleString('ar-EG');

/** «محل بسيط»: just the numbers that matter, big — today and this month. */
export default function SimpleStats({ shopId }: { shopId: string }) {
  const translate = useT();
  const [today, setToday] = useState<R | null>(null);
  const [month, setMonth] = useState<R | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const to = cairoDay();
    const from = to.slice(0, 8) + '01';
    call<R>('shop_report', { p_shop: shopId, p_from: to, p_to: to }).then(setToday).catch((e) => setErr((e as Error).message));
    call<R>('shop_report', { p_shop: shopId, p_from: from, p_to: to }).then(setMonth).catch((e) => setErr((e as Error).message));
  }, [shopId]);
  const block = (title: string, r: R | null) => (
    <section className="grid gap-2">
      <h2 className="desk-h"><Icon name="chart" size={22} />{title}</h2>
      {!r ? <div className="empty">{translate('بنحسب...')}</div> : (
        <div className="simple-stats">
          <div className="kpi"><Icon name="users" size={24} /><b className="num">{n(r.customers)}</b><span>{translate('زبون')}</span></div>
          <div className="kpi"><Icon name="cash" size={24} /><b className="num">{n(r.income)}</b><span>{translate('جنيه')}</span></div>
          <div className="kpi"><Icon name="phone" size={24} /><b className="num">{n(r.app_bookings)}</b><span>{translate('حجز من احلقلي')}</span></div>
          <div className={`kpi${r.no_shows ? ' warn' : ''}`}><Icon name="alert" size={24} /><b className="num">{n(r.no_shows)}</b><span>{translate('مجاش')}</span></div>
        </div>
      )}
    </section>
  );
  return (
    <div className="grid gap-3">
      {err && <p className="err">{err}</p>}
      {block(translate('النهارده'), today)}
      {block(translate('الشهر ده'), month)}
      <span className="muted small">{translate('الأرقام من الحجوزات اللي خلصت.')}</span>
    </div>
  );
}
