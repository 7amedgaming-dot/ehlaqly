'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { cairoDay } from './pos-lib';
import { MONEY_MASK, moneyMasked } from './money-mask';

type R = { customers: number; income: number; app_bookings: number; no_shows: number };
const n = (x: number | null | undefined) => (x ?? 0).toLocaleString(uiLocale());

/** «محل بسيط»: just the numbers that matter, big — today and this month. */
export default function SimpleStats({ shopId, refresh = 0 }: { shopId: string; refresh?: number }) {
  const t = useT();
  const [today, setToday] = useState<R | null>(null);
  const [month, setMonth] = useState<R | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const to = cairoDay();
    const from = to.slice(0, 8) + '01';
    call<R>('shop_report', { p_shop: shopId, p_from: to, p_to: to }).then(setToday).catch((e) => setErr((e as Error).message));
    call<R>('shop_report', { p_shop: shopId, p_from: from, p_to: to }).then(setMonth).catch((e) => setErr((e as Error).message));
  }, [shopId, refresh]);
  const block = (title: string, r: R | null) => (
    <section className="grid gap-2">
      <h2 className="desk-h"><Icon name="chart" size={22} />{t(title)}</h2>
      {!r ? <div className="empty">{t('بنحسب...')}</div> : (
        <div className="simple-stats">
          <div className="kpi"><Icon name="users" size={24} /><b className="num">{n(r.customers)}</b><span>{t('زبون')}</span></div>
          <div className="kpi"><Icon name="cash" size={24} /><b className="num">{moneyMasked() ? MONEY_MASK : n(r.income)}</b><span>{t('جنيه')}</span></div>
          <div className="kpi"><Icon name="phone" size={24} /><b className="num">{n(r.app_bookings)}</b><span>{t('حجز من احلقلي')}</span></div>
          <div className={`kpi${r.no_shows ? ' warn' : ''}`}><Icon name="alert" size={24} /><b className="num">{n(r.no_shows)}</b><span>{t('مجاش')}</span></div>
        </div>
      )}
    </section>
  );
  return (
    <div className="grid gap-3">
      {err && <p className="err">{err}</p>}
      {block('النهارده', today)}
      {block('الشهر ده', month)}
      <span className="muted small">{t('الأرقام من الحجوزات اللي خلصت والزباين اللي سجلتهم.')}</span>
      {today && (
        <a className="btn ghost" target="_blank" rel="noreferrer"
          href={`https://wa.me/?text=${encodeURIComponent(`ملخص النهارده:
• ${n(today.customers)} زبون
• ${n(today.income)} جنيه
• ${n(today.app_bookings)} حجز من احلقلي
• ${n(today.no_shows)} مجاش`)}`}>
          <Icon name="share" size={18} />{t('ابعت ملخص النهارده على واتساب')}</a>
      )}
    </div>
  );
}
