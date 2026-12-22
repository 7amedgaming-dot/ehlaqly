'use client';
// Admin 2.0 §16: a month of bookings at a glance. A day counts the bookings made on it (Cairo), the same day the log's
// «من / لحد» filter uses, so opening a day always lists what its number says.
import { useEffect, useState } from 'react';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import Icon from './Icon';

type Day = { day: string; n: number; done: number };
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
/** First day of the month `by` months away from `first`. */
const shift = (first: string, by: number) => { const d = utc(first); d.setUTCMonth(d.getUTCMonth() + by); return iso(d); };

export default function AdminBookingCalendar({ selected, onDay }: { selected: string | null; onDay: (day: string) => void }) {
  const t = useT();
  const today = cairoToday();
  const [first, setFirst] = useState(() => `${today.slice(0, 7)}-01`);
  const [result, setResult] = useState<{ first: string; days?: Record<string, Day>; error?: string } | null>(null);
  const last = iso(new Date(utc(shift(first, 1)).getTime() - 86400000));
  useEffect(() => {
    let live = true;
    void call<{ by_day?: Day[] }>('admin_booking_report', { p_from: first, p_to: last })
      .then((r) => { if (live) setResult({ first, days: Object.fromEntries((r?.by_day ?? []).map((d) => [d.day, d])) }); })
      .catch((e: Error) => { if (live) setResult({ first, error: e.message }); });
    return () => { live = false; };
  }, [first, last]);
  const current = result?.first === first ? result : null;
  const fmt = (day: string, o: Intl.DateTimeFormatOptions) => utc(day).toLocaleDateString(uiLocale(), { ...o, timeZone: 'UTC' });
  const n = (x: number) => x.toLocaleString(uiLocale());
  const days = Array.from({ length: Number(last.slice(8)) }, (_, i) => `${first.slice(0, 8)}${String(i + 1).padStart(2, '0')}`);
  const lead = (utc(first).getUTCDay() + 1) % 7; // the week starts on Saturday
  return (
    <section className="card grid gap-3" aria-label={t('تقويم الحجوزات')}>
      <h2 className="h3 row"><Icon name="calendar" size={22} />{t('تقويم الحجوزات')}</h2>
      <p className="small muted">{t('الرقم هو الحجوزات اللي اتعملت في اليوم ده. دوس على اليوم تشوفها في السجل.')}</p>
      <div className="between">
        <button type="button" className="btn sm ghost" aria-label={t('الشهر اللي قبله')} onClick={() => setFirst(shift(first, -1))}>{t('اللي قبله')}</button>
        <b aria-live="polite">{fmt(first, { month: 'long', year: 'numeric' })}</b>
        <button type="button" className="btn sm ghost" aria-label={t('الشهر اللي بعده')} disabled={first.slice(0, 7) >= today.slice(0, 7)} onClick={() => setFirst(shift(first, 1))}>{t('اللي بعده')}</button>
      </div>
      {!current && <p className="muted small" role="status">{t('بنحمّل...')}</p>}
      {current?.error && <p className="err" role="alert">{t(current.error)}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, textAlign: 'center' }}>
        {/* 2026-01-03 is a Saturday */}
        {Array.from({ length: 7 }, (_, i) => <span key={i} className="small muted" aria-hidden="true">{fmt(`2026-01-0${i + 3}`, { weekday: 'narrow' })}</span>)}
        {days.map((day, i) => {
          const d = current?.days?.[day];
          return (
            <button key={day} type="button" className={`chip${selected === day ? ' on' : ''}`} disabled={!d} aria-pressed={selected === day} aria-current={day === today ? 'date' : undefined}
              aria-label={d ? t('{day}: {n} حجز، خلص منهم {done}', { day: fmt(day, { day: 'numeric', month: 'long' }), n: n(d.n), done: n(d.done) }) : fmt(day, { day: 'numeric', month: 'long' })}
              onClick={() => onDay(day)}
              style={{ display: 'grid', justifyItems: 'center', gap: 0, padding: '4px 0', minWidth: 0, minHeight: 48, borderRadius: 12, ...(i === 0 ? { gridColumnStart: lead + 1 } : {}),
                ...(day === today ? { outline: '2px solid var(--accent)', outlineOffset: -2 } : {}) }}>
              <span className="small">{n(Number(day.slice(8)))}</span><b className="num" style={d && d.n > 999 ? { fontSize: 11 } : undefined}>{d ? n(d.n) : '·'}</b>
            </button>
          );
        })}
      </div>
    </section>
  );
}
