'use client';
import { uiLocale } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';

type Row = { request_id: string; name: string; phone: string | null; people: number; requested_at: string; scheduled_at: string | null; price: number; status: string };

/** How each request ended, in plain words. */
const STATUS: Record<string, { label: string; cls: string }> = {
  requested: { label: 'مستني ردك', cls: 'warn' },
  booked: { label: 'ميعاد متأكد', cls: 'ok' },
  queued: { label: 'في الدور', cls: 'ok' },
  called: { label: 'في الدور', cls: 'ok' },
  serving: { label: 'بيحلق', cls: 'ok' },
  done: { label: 'خلص', cls: 'ok' },
  paid: { label: 'خلص', cls: 'ok' },
  rejected: { label: 'اترفض', cls: 'off' },
  expired: { label: 'ما اتردش عليه', cls: 'off' },
  cancelled: { label: 'اتلغى', cls: 'off' },
  no_show: { label: 'مجاش', cls: 'off' },
};

const when = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Groups of statuses for the filter. */
const HISTORY_WINDOWS = [7, 30, 90, 365] as const;

const GROUPS: { k: string; label: string; has: string[] }[] = [
  { k: 'all', label: 'الكل', has: [] },
  { k: 'new', label: 'جديدة', has: ['requested'] },
  { k: 'ok', label: 'مؤكدة', has: ['booked', 'queued', 'called', 'serving'] },
  { k: 'done', label: 'مكتملة', has: ['done', 'paid'] },
  { k: 'off', label: 'ملغاة', has: ['rejected', 'expired', 'cancelled', 'no_show'] },
];
const matches = (q: string, name: string, phone: string | null) => {
  const x = q.trim();
  return !x || name.includes(x) || (phone ?? '').replace(/\D/g, '').includes(x.replace(/\D/g, '') || '\u0000');
};

/**
 * «سجل الطلبات»: the most recent shop booking requests within the selected period and how each one ended (list, with
 * search and a status filter), and the calendar of timed bookings by day, week or month (master plan R10.14).
 */
export default function RequestLog({ shopId }: { shopId: string }) {
  const t = useT();
  const [view, setView] = useState<'list' | 'cal'>('list');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('all');
  const [days, setDays] = useState<(typeof HISTORY_WINDOWS)[number]>(30);
  useEffect(() => {
    if (view !== 'list') return;
    let current = true;
    setRows(null);
    setErr(null);
    void call<Row[]>('shop_request_log', { p_shop: shopId, p_days: days })
      .then((data) => { if (current) setRows(data); })
      .catch((e: Error) => { if (current) { setErr(e.message); setRows([]); } });
    return () => { current = false; };
  }, [shopId, days, view]);
  const g = GROUPS.find((x) => x.k === group)!;
  const shown = (rows ?? []).filter((r) => (!g.has.length || g.has.includes(r.status)) && matches(q, r.name, r.phone));
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="clock" size={22} />{t('سجل الطلبات')}</h2>
      <div className="chips" role="tablist">
        <button role="tab" aria-selected={view === 'list'} className={`chip${view === 'list' ? ' on' : ''}`} onClick={() => setView('list')}>{t('قائمة')}</button>
        <button role="tab" aria-selected={view === 'cal'} className={`chip${view === 'cal' ? ' on' : ''}`} onClick={() => setView('cal')}>{t('تقويم')}</button>
      </div>
      {view === 'cal' ? <Calendar shopId={shopId} /> : (
        <>
          <label className="field">
            {t('مدة سجل الطلبات')}
            <select className="input" value={days} onChange={(e) => {
              const range = HISTORY_WINDOWS.find((value) => value === Number(e.target.value));
              if (range) setDays(range);
            }}>
              {HISTORY_WINDOWS.map((range) => <option key={range} value={range}>{t('آخر {days} يوم', { days: range.toLocaleString(uiLocale()) })}</option>)}
            </select>
          </label>
          {rows && rows.length === 300 && <span className="muted small">{t('ظاهر آخر 300 طلب في المدة دي.')}</span>}
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('دوّر بالاسم أو الرقم')} aria-label={t('دوّر بالاسم أو الرقم')} />
          <div className="chips">{GROUPS.map((x) => <button key={x.k} className={`chip${group === x.k ? ' on' : ''}`} onClick={() => setGroup(x.k)}>{t(x.label)}</button>)}</div>
          {rows === null && <div className="empty small" aria-busy="true">{t('لحظة...')}</div>}
          {err && <p className="err">{err}</p>}
          {rows && !shown.length && !err && <div className="empty small">{t('مفيش طلبات هنا.')}</div>}
          {shown.map((r) => {
            const s = STATUS[r.status] ?? { label: r.status, cls: '' };
            return (
              <article key={r.request_id} className="between" style={{ gap: 8 }}>
                <span className="grid" style={{ gap: 2 }}>
                  <b>{t(r.name)}{r.people > 1 ? t(' · {v0} {v1}', { v0: r.people.toLocaleString(uiLocale()), v1: t('أفراد') }) : ''}</b>
                  <span className="muted small">{when(r.requested_at)}{r.scheduled_at ? t(' · {v0} {v1}', { v0: t('ميعاد'), v1: when(r.scheduled_at) }) : ''}</span>
                </span>
                <span className={`pill ${s.cls}`}>{t(s.label)}</span>
              </article>
            );
          })}
        </>
      )}
      <BlockedCustomers shopId={shopId} />
    </section>
  );
}

type CalRow = { request_id: string; at: string; name: string; people: number; price: number; status: string };
const cairoDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const addDays = (day: string, n: number) => cairoDay(new Date(new Date(day + 'T12:00:00Z').getTime() + n * 86400000));

/** Timed bookings by day, week or month; arrows move by one period. */
function Calendar({ shopId }: { shopId: string }) {
  const t = useT();
  const [span, setSpan] = useState<'day' | 'week' | 'month'>('week');
  const [from, setFrom] = useState(() => cairoDay(new Date()));
  const [rows, setRows] = useState<CalRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const len = span === 'day' ? 1 : span === 'week' ? 7 : 30;
  const to = addDays(from, len - 1);
  useEffect(() => {
    setRows(null); setErr(null);
    void call<CalRow[]>('shop_calendar', { p_shop: shopId, p_from: from, p_to: to }).then(setRows).catch((e) => { setErr((e as Error).message); setRows([]); });
  }, [shopId, from, to]);
  const days = Array.from({ length: len }, (_, i) => addDays(from, i));
  const label = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });
  const hour = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
  return (
    <div className="grid gap-2">
      <div className="chips">{(['day', 'week', 'month'] as const).map((k) => (
        <button key={k} className={`chip${span === k ? ' on' : ''}`} onClick={() => setSpan(k)}>{t(k === 'day' ? 'يوم' : k === 'week' ? 'أسبوع' : 'شهر')}</button>))}</div>
      <div className="between">
        <button className="btn sm ghost" onClick={() => setFrom(addDays(from, -len))} aria-label={t('اللي قبل')}><Icon name="chevron" size={18} /></button>
        <b className="small">{label(from)}{len > 1 ? ` – ${label(to)}` : ''}</b>
        <button className="btn sm ghost" onClick={() => setFrom(addDays(from, len))} aria-label={t('اللي بعد')}><Icon name="chevron" size={18} className="flip" /></button>
      </div>
      {rows === null && <div className="empty small" aria-busy="true">{t('لحظة...')}</div>}
      {err && <p className="err">{err}</p>}
      {rows && days.map((d) => {
        const list = rows.filter((r) => cairoDay(new Date(r.at)) === d);
        if (!list.length && len > 7) return null;   // a month shows only the days with bookings
        return (
          <div key={d} className="grid gap-1">
            <b className="small">{label(d)}</b>
            {!list.length ? <span className="muted small">{t('مفيش مواعيد.')}</span> : list.map((r) => {
              const s = STATUS[r.status] ?? { label: r.status, cls: '' };
              return (
                <div key={r.request_id} className="between small">
                  <span><b className="num">{hour(r.at)}</b> · {t(r.name)}{r.people > 1 ? t(' · {v0} {v1}', { v0: r.people.toLocaleString(uiLocale()), v1: t('أفراد') }) : ''}</span>
                  <span className={`pill ${s.cls}`}>{t(s.label)}</span>
                </div>
              );
            })}
          </div>
        );
      })}
      {rows && !rows.length && len > 7 && <div className="empty small">{t('مفيش مواعيد في الشهر ده.')}</div>}
    </div>
  );
}

type Blocked = { customer_id: string; name: string; no_shows: number; at: string };

/** Customers this shop stopped from booking with it (from a request's «ارفض وامنعه»), with an undo. */
function BlockedCustomers({ shopId }: { shopId: string }) {
  const t = useT();
  const [list, setList] = useState<Blocked[]>([]);
  const load = useCallback(() => { void call<Blocked[]>('shop_blocked_customers', { p_shop: shopId }).then(setList).catch(softFail(setList, [])); }, [shopId]);
  useEffect(() => { load(); }, [load]);
  if (!list.length) return null;
  return (
    <div className="grid gap-2" style={{ marginTop: 8 }}>
      <b className="row"><Icon name="lock" size={18} />{t('زباين ممنوعين يحجزوا عندك')}</b>
      {list.map((b) => (
        <div key={b.customer_id} className="between">
          <span>{t(b.name)}{b.no_shows > 0 ? <span className="muted small"> · {t('مجاش {n} مرة', { n: b.no_shows.toLocaleString(uiLocale()) })}</span> : null}</span>
          <button className="btn sm ghost" onClick={() => void call('shop_unblock_customer', { p_shop: shopId, p_customer: b.customer_id }).then(load)}>{t('رجّعه')}</button>
        </div>
      ))}
    </div>
  );
}
