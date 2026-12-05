'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Booking = {
  id: string; group_id: string | null; booking_no?: number | null; no: number | null; shop: string; source: string;
  status: string; created_at: string; scheduled_at: string | null;
};
type Page = { items: Booking[]; hasMore: boolean };
type Query = { status: string; reference: string; before?: Booking };
const INITIAL: Query = { status: '', reference: '' };
const STATUS: Record<string, string> = {
  requested: 'في انتظار الرد', booked: 'ميعاد متأكد', queued: 'في الدور', called: 'اتنادى عليه',
  serving: 'بيحلق', done: 'خلص', paid: 'اتدفع', cancelled: 'اتلغى', rejected: 'اترفض',
  expired: 'ما اتردش عليه', no_show: 'مجاش',
};
const SOURCE: Record<string, string> = { app: 'حجز احلقلي', walk_in: 'زيارة المحل', qr: 'QR' };
const date = (value: string) => new Date(value).toLocaleString(uiLocale(), {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo',
});

export default function AdminBookings() {
  const t = useT();
  const [reference, setReference] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState(INITIAL);
  const [result, setResult] = useState<{ query: Query; page?: Page; error?: string }>();
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    let active = true;
    void call<Page>('admin_bookings', {
      p_status: query.status || null, p_reference: query.reference || null,
      p_before_at: query.before?.created_at ?? null, p_before_id: query.before?.id ?? null,
    }).then((page) => { if (active) setResult({ query, page }); })
      .catch((error: Error) => { if (active) setResult({ query, error: error.message }); });
    return () => { active = false; };
  }, [query]);
  const current = result?.query === query ? result : null;
  const last = current?.page?.items.at(-1);

  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="calendar" size={22} />{t('سجل الحجوزات')}</h2>
      <form className="grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        const value = reference.trim();
        if (value && !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)) {
          setInvalid(true);
          return;
        }
        setInvalid(false);
        setQuery({ status, reference: value });
      }}>
        <div className="two-inputs">
          <label className="field"><span>{t('مرجع الحجز')}</span>
            <input className="input" value={reference} maxLength={36} dir="ltr" aria-invalid={invalid}
              aria-describedby={invalid ? 'booking-ref-error' : undefined} onChange={(e) => { setReference(e.target.value); setInvalid(false); }} />
          </label>
          <label className="field"><span>{t('حالة الحجز')}</span>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">{t('كل الحالات')}</option>
              {Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
            </select>
          </label>
        </div>
        {invalid && <p id="booking-ref-error" className="err" role="alert">{t('اكتب مرجع الحجز كامل.')}</p>}
        <button type="submit" className="btn sm ghost">{t('دوّر')}</button>
      </form>
      {!current && <p className="muted small" role="status">{t('بنحمّل...')}</p>}
      {current?.error && <p className="err" role="alert">{t(current.error)}</p>}
      {current?.page?.items.length === 0 && <p className="muted">{t('مفيش حجوزات مطابقة.')}</p>}
      {current?.page?.items.map((row) => (
        <article key={row.id} className="card grid gap-1">
          <div className="between"><b>{row.shop}{row.booking_no != null ? ` · ${t('رقم الحجز')} ${row.booking_no.toLocaleString(uiLocale())}` : row.no != null ? ` · #${row.no}` : ''}</b><span className="pill">{t(STATUS[row.status] ?? row.status)}</span></div>
          <span className="small muted">{t(SOURCE[row.source] ?? row.source)} · {date(row.created_at)}</span>
          {row.scheduled_at && <span className="small">{t('ميعاد الحجز')} · {date(row.scheduled_at)}</span>}
          <span className="small muted" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{row.group_id || row.id}</span>
        </article>
      ))}
      <div className="chips">
        {query.before && <button className="btn sm ghost" onClick={() => setQuery({ status: query.status, reference: query.reference })}>{t('أول صفحة')}</button>}
        {current?.page?.hasMore && last && <button className="btn sm ghost" onClick={() => setQuery({ ...query, before: last })}>{t('عرض حجوزات أقدم')}</button>}
      </div>
    </section>
  );
}
