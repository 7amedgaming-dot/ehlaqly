'use client';

import { useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { usePrefs } from '@/components/PrefsProvider';
import { fmtNum } from '@/lib/i18n';
import { call } from '@/lib/sb';
import { cairoDay } from './pos-lib';
import { dailyShareUrl, timeFromInput } from './daily-tools';

export function BusyReply({ send }: { send: (reason: string) => Promise<boolean> }) {
  const { t, prefs: { lang } } = usePrefs();
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const clock = timeFromInput(time, 'ar');
  return <details>
    <summary className="link-btn small">{t('رد سريع لو المحل زحمة')}</summary>
    <form className="grid gap-2 mt-2" onSubmit={async (event) => {
      event.preventDefault();
      if (!clock) return;
      setBusy(true);
      try { await send('زحمة دلوقتي. تعالى الساعة ' + clock + '.'); }
      finally { setBusy(false); }
    }}>
      <label className="field">{t('تعالى الساعة')}<input type="time" className="input" dir="ltr" required value={time} onChange={(e) => setTime(e.target.value)} /></label>
      {clock && <span className="small muted">{t('زحمة دلوقتي. تعالى الساعة {time}.', { time: timeFromInput(time, lang) ?? '' })}</span>}
      <button className="btn sm ghost" type="submit" disabled={busy || !clock}>{t('ابعت الرد وارفض الطلب')}</button>
    </form>
  </details>;
}

type Totals = { customers: number; income: number; app_bookings: number; no_shows: number; expenses?: number; profit?: number };

export default function DailyTools({ shopId, shopName, owner }: { shopId: string; shopName: string; owner: boolean }) {
  const { t, prefs: { lang } } = usePrefs();
  const [summary, setSummary] = useState<Totals | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true); setErr(null);
    const day = cairoDay();
    try { setSummary(await call<Totals>('shop_report', { p_shop: shopId, p_from: day, p_to: day })); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  const number = (value: number) => fmtNum(value, lang);
  const lines = summary ? [
    t('الزباين {count}', { count: number(summary.customers) }),
    t('الدخل {amount} جنيه', { amount: number(summary.income) }),
    t('حجوزات احلقلي {count}', { count: number(summary.app_bookings) }),
    t('اللي مجوش {count}', { count: number(summary.no_shows) }),
    ...(summary.expenses == null ? [] : [t('المصاريف {amount} جنيه', { amount: number(summary.expenses) })]),
  ] : [];
  return <div className="grid gap-2">
    <div className="row flex-wrap">
      <Link className="btn sm ghost" href="/settings"><Icon name="gear" size={16} />{t('شكل التطبيق والوضع الليلي')}</Link>
      {owner && <button type="button" className="btn sm ghost" disabled={busy} onClick={load}><Icon name="chart" size={16} />{t('ملخص النهارده')}</button>}
    </div>
    {err && <p className="err" role="alert">{err}</p>}
    {summary && <section className="card grid gap-2">
      <b>{t('ملخص النهارده')}</b>
      <ul className="grid small">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
      <a className="btn sm ghost" href={dailyShareUrl(shopName, [t('ملخص النهارده'), ...lines])} target="_blank" rel="noreferrer">
        <Icon name="share" size={16} />{t('شارك الملخص على واتساب')}
      </a>
    </section>}
  </div>;
}
