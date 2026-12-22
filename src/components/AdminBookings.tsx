'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { askConfirm } from '@/components/Dialogs';
import { Loading } from '@/components/ui';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { fmtCode, uiLocale } from '@/lib/i18n';
import { createPortal } from 'react-dom';
import { call } from '@/lib/sb';
import type { TicketStatus } from '@/lib/types';
import AdminBookingCalendar from './AdminBookingCalendar';
import { BOOKING_STATUS } from './admin-labels';
import { downloadCsv, toCsv } from './barber/acc-lib';

type Booking = {
  id: string; group_id: string | null; booking_no?: number | null; no: number | null; shop: string; source: string;
  status: TicketStatus; created_at: string; scheduled_at: string | null; barber?: string | null; services?: string[]; wait_min?: number; late?: boolean;
};
type Detail = Booking & { shop_id: string; shop_code?: number; customer: string | null; phone_last4: string | null; duration_min: number; price: number;
  reason: string | null; people: { id: string; no: number; status: string }[]; timeline: { step: string; at: string }[];
  admin_actions: { at: string; by: string; reason: string | null }[] };
type Report = { total: number; by_status: Record<string, number>; by_source: Record<string, number>; cancel_pct: number | null;
  no_show_pct: number | null; avg_wait_min: number | null; late_now: number; by_day: { day: string; n: number; done: number }[] };
const STEP: Record<string, string> = { created: 'اتعمل', requested: 'اتطلب', proposed: 'المحل اقترح ميعاد', responded: 'المحل رد',
  reminded: 'اتبعت تذكير', late: 'اتأخر', called: 'اتنادى عليه', started: 'بدأ', finished: 'خلص', pay_confirmed: 'الدفع اتأكد' };
const iso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
type Page = { items: Booking[]; hasMore: boolean };
type Query = { status: string; reference: string; shop?: string; source?: string; from?: string; to?: string; late?: boolean; before?: Booking };
const INITIAL: Query = { status: '', reference: '' };
const SOURCE: Record<string, string> = { app: 'حجز احلقلي', walk_in: 'زيارة المحل', qr: 'QR' };
const date = (value: string) => new Date(value).toLocaleString(uiLocale(), {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo',
});

/** One page (50) of the log, newest first. */
async function fetchPage(query: Query): Promise<Page> {
  const loadPage = (status: string) => call<Page>('admin_bookings', {
    p_status: status || null, p_reference: query.reference || null,
    p_before_at: query.before?.created_at ?? null, p_before_id: query.before?.id ?? null,
    ...(query.shop || query.source || query.from || query.to || query.late ? { p_shop: query.shop || null, p_source: query.source || null,
      p_from: query.from || null, p_to: query.to || null, p_late: !!query.late } : {}),
  });
  if (query.status !== 'finished') return loadPage(query.status);
  // The overview's completed count includes both paid and done. Merge the two ordered pages
  // using the same global cursor rather than silently dropping paid rows.
  const [done, paid] = await Promise.all([loadPage('done'), loadPage('paid')]);
  const items = [...done.items, ...paid.items].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id));
  return { items: items.slice(0, 50), hasMore: done.hasMore || paid.hasMore || items.length > 50 };
}
// shortcut: 5000 rows are read 50 at a time from the browser; add an export function to the database if the team needs more.
const EXPORT_MAX = 5000;
/** «2026-12-22 14:05» in Cairo time: sorts and reads the same in every spreadsheet. */
const stamp = (value: string | null) => value ? new Date(value).toLocaleString('sv-SE', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }) : '';

export default function AdminBookings({ canCancel = false, initialView = '', from = '', to = '' }: { canCancel?: boolean; initialView?: string; from?: string; to?: string }) {
  const t = useT();
  const [reference, setReference] = useState('');
  const [status, setStatus] = useState(initialView === 'no-show' ? 'no_show' : initialView === 'finished' ? 'finished' : '');
  const [more, setMore] = useState({ shop: '', source: initialView === 'app' ? 'app' : '', from, to, late: false });
  const [open, setOpen] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState<Query>(() => initialView ? { status, reference: '', ...more } : INITIAL);
  const [result, setResult] = useState<{ query: Query; page?: Page; error?: string }>();
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    let active = true;
    const request = fetchPage(query);
    void request.then((page) => { if (active) setResult({ query, page }); })
      .catch((error: Error) => { if (active) setResult({ query, error: error.message }); });
    return () => { active = false; };
  }, [query, revision]);
  const current = result?.query === query ? result : null;
  const [exporting, setExporting] = useState<number | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  /** Every booking of the search on screen, not only the open page. */
  const exportCsv = async () => {
    setExporting(0); setNote(null);
    try {
      const rows: Booking[] = [];
      let page: Page;
      do {
        page = await fetchPage({ ...query, before: rows.at(-1) });
        if (!alive.current) return;
        rows.push(...page.items);
        setExporting(rows.length);
      } while (page.hasMore && page.items.length && rows.length < EXPORT_MAX);
      const cols = [['ref', 'مرجع الحجز'], ['booking_no', 'رقم الحجز'], ['no', 'رقم الدور'], ['shop', 'المحل'], ['source', 'نوع الحجز'], ['status', 'حالة الحجز'],
        ['created', 'اتعمل'], ['scheduled', 'ميعاد الحجز'], ['late', 'متأخر'], ['barber', 'الحلاق'], ['services', 'الخدمة'], ['wait', 'متوسط الانتظار المتوقع (دقيقة)']]
        .map(([key, label]) => ({ key, label: t(label) }));
      downloadCsv(`ehlaqly-bookings-${iso(new Date())}.csv`, toCsv(rows.map((b) => ({
        ref: b.group_id || b.id, booking_no: b.booking_no, no: b.no, shop: b.shop, source: t(SOURCE[b.source] ?? b.source), status: t(BOOKING_STATUS[b.status] ?? b.status),
        created: stamp(b.created_at), scheduled: stamp(b.scheduled_at), late: t(b.late ? 'أيوه' : 'لأ'), barber: b.barber, services: b.services?.join('، '), wait: b.wait_min,
      })), cols, { literalText: true }));
      const count = rows.length.toLocaleString(uiLocale());
      setNote(page.hasMore ? { ok: false, text: t('الملف فيه أحدث {n} حجز بس. اختار فترة أقصر عشان تاخد الباقي.', { n: count }) } : { ok: true, text: t('اتصدّر {n} حجز.', { n: count }) });
    } catch (e) { if (alive.current) setNote({ ok: false, text: (e as Error).message }); } finally { if (alive.current) setExporting(null); }
  };
  const last = current?.page?.items.at(-1);
  const log = useRef<HTMLElement>(null);
  /** A day of the calendar: the other filters are cleared, so the log lists every booking the day counts. */
  const openDay = (day: string) => {
    const only = { shop: '', source: '', from: day, to: day, late: false };
    setReference(''); setInvalid(false); setStatus(''); setMore(only); setQuery({ ...INITIAL, ...only });
    log.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <>
    {!initialView && <BookingReport />}
    {!initialView && <AdminBookingCalendar selected={query.from && query.from === query.to ? query.from : null} onDay={openDay} />}
    <section ref={log} className="card grid gap-3" style={{ scrollMarginTop: 80 }}>
      <h2 className="h3 between wrap"><span className="row"><Icon name="calendar" size={22} />{t('سجل الحجوزات')}</span>
        <button type="button" className="btn sm ghost" disabled={exporting != null || !current?.page?.items.length} onClick={() => void exportCsv()}><Icon name="download" size={16} />
          {exporting == null ? t('صدّر CSV') : t('بنجهّز الملف... ({n})', { n: exporting.toLocaleString(uiLocale()) })}</button></h2>
      {note && <p className={note.ok ? 'note ok' : 'err'} role="status"><span>{note.text}</span></p>}
      <form className="grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        const value = reference.trim();
        if (value && !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)) {
          setInvalid(true);
          return;
        }
        setInvalid(false);
        setQuery({ status, reference: value, ...more });
      }}>
        <div className="two-inputs">
          <label className="field"><span>{t('مرجع الحجز')}</span>
            <input className="input" value={reference} maxLength={36} dir="ltr" aria-invalid={invalid}
              aria-describedby={invalid ? 'booking-ref-error' : undefined} onChange={(e) => { setReference(e.target.value); setInvalid(false); }} />
          </label>
          <label className="field"><span>{t('حالة الحجز')}</span>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">{t('كل الحالات')}</option><option value="finished">{t('حلاقة خلصت')}</option>
              {Object.entries(BOOKING_STATUS).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
            </select>
          </label>
        </div>
        <div className="row wrap gap-2">
          <input className="input sm" value={more.shop} maxLength={80} placeholder={t('اسم المحل')} aria-label={t('اسم المحل')} onChange={(e) => setMore({ ...more, shop: e.target.value })} />
          <select className="input sm" aria-label={t('نوع الحجز')} value={more.source} onChange={(e) => setMore({ ...more, source: e.target.value })}>
            <option value="">{t('كل الأنواع')}</option>{Object.entries(SOURCE).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
          <label className="row small">{t('من')}<input className="input sm" type="date" value={more.from} onChange={(e) => setMore({ ...more, from: e.target.value })} /></label>
          <label className="row small">{t('لحد')}<input className="input sm" type="date" value={more.to} onChange={(e) => setMore({ ...more, to: e.target.value })} /></label>
          <label className="row small"><input type="checkbox" checked={more.late} onChange={(e) => setMore({ ...more, late: e.target.checked })} />{t('متأخرة بس')}</label>
        </div>
        {invalid && <p id="booking-ref-error" className="err" role="alert">{t('اكتب مرجع الحجز كامل.')}</p>}
        <button type="submit" className="btn sm ghost">{t('دوّر')}</button>
      </form>
      {!current && <p className="muted small" role="status">{t('بنحمّل...')}</p>}
      {current?.error && <p className="err" role="alert">{t(current.error)}</p>}
      {current?.page?.items.length === 0 && <p className="muted">{t('مفيش حجوزات مطابقة.')}</p>}
      {current?.page?.items.map((row) => (
        <article key={row.id} className="card grid gap-1">
          <div className="between"><b>{row.shop}{row.booking_no != null ? ` · ${t('رقم الحجز')} ${row.booking_no.toLocaleString(uiLocale())}` : row.no != null ? ` · #${row.no}` : ''}</b><span className="pill">{t(BOOKING_STATUS[row.status] ?? row.status)}</span></div>
          <span className="small muted">{t(SOURCE[row.source] ?? row.source)} · {date(row.created_at)}</span>
          {row.scheduled_at && <span className="small">{t('ميعاد الحجز')} · {date(row.scheduled_at)}{row.late ? <b className="err"> · {t('متأخر')}</b> : null}</span>}
          {(row.barber || row.services?.length) && <span className="small muted">{[row.barber, row.services?.join('، ')].filter(Boolean).join(' · ')}{row.wait_min ? ` · ${t('انتظار متوقع {n} دقيقة', { n: row.wait_min })}` : ''}</span>}
          <button type="button" className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setOpen(row.group_id || row.id)}>{t('التفاصيل')}</button>
          <span className="small muted" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{row.group_id || row.id}</span>
        </article>
      ))}
      <div className="chips">
        {query.before && <button className="btn sm ghost" onClick={() => setQuery({ ...query, before: undefined })}>{t('أول صفحة')}</button>}
        {current?.page?.hasMore && last && <button className="btn sm ghost" onClick={() => setQuery({ ...query, before: last })}>{t('عرض حجوزات أقدم')}</button>}
      </div>
      {/* in a portal: a card can be the containing block of a fixed backdrop on some widths */}
      {open && createPortal(<BookingDetail id={open} canCancel={canCancel} onClose={() => setOpen(null)} onChanged={() => setRevision((n) => n + 1)} />, document.body)}
    </section>
    </>
  );
}

/** §16 report: how bookings went in a period (counts, cancel and no-show rates, first wait, per day). */
function BookingReport() {
  const t = useT();
  const [days, setDays] = useState(7);
  const [r, setR] = useState<{ days: number; data: Report } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const to = iso(new Date()); const from = iso(new Date(Date.now() - (days - 1) * 86400000));
    void call<Report>('admin_booking_report', { p_from: from, p_to: to }).then((data) => { if (live) setR({ days, data }); })
      .catch((e) => { if (live) setErr((e as Error).message); });
    return () => { live = false; };
  }, [days]);
  // a reply without the fields (old server, empty answer) shows nothing rather than breaking the page
  const d = r?.days === days && r.data?.by_status ? r.data : null;
  const n = (x: number | null | undefined) => (x ?? 0).toLocaleString(uiLocale());
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="chart" size={22} />{t('أداء الحجوزات')}</h2>
      <div className="range-seg" role="tablist">
        {([[1, 'النهارده'], [7, 'آخر 7 أيام'], [30, 'آخر 30 يوم']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={days === k} className={days === k ? 'on' : ''} onClick={() => setDays(k)}>{t(l)}</button>)}
      </div>
      {err && <p className="err">{err}</p>}
      {!d ? !err && !r && <Loading /> : <>
        <div className="kpi-grid">
          <div className="kpi"><Icon name="calendar" size={20} /><b className="num">{n(d.total)}</b><span>{t('حجز')}</span></div>
          <div className="kpi"><Icon name="check" size={20} /><b className="num">{n((d.by_status.done ?? 0) + (d.by_status.paid ?? 0))}</b><span>{t('خلصوا')}</span></div>
          <div className="kpi"><Icon name="x" size={20} /><b className="num">{n(d.cancel_pct)}%</b><span>{t('اتلغت أو اترفضت')}</span></div>
          <div className="kpi"><Icon name="alert" size={20} /><b className="num">{n(d.no_show_pct)}%</b><span>{t('مجاش')}</span></div>
          <div className="kpi"><Icon name="clock" size={20} /><b className="num">{n(d.avg_wait_min)}</b><span>{t('متوسط الانتظار المتوقع (دقيقة)')}</span></div>
          <div className={`kpi${d.late_now ? ' warn' : ''}`}><Icon name="bell" size={20} /><b className="num">{n(d.late_now)}</b><span>{t('متأخرة دلوقتي')}</span></div>
        </div>
        <div className="chips">{Object.entries(d.by_source ?? {}).map(([k, v]) => <span key={k} className="chip">{t(SOURCE[k] ?? k)}: <b className="num">{n(v)}</b></span>)}</div>
      </>}
    </section>
  );
}

/** One booking (or group): what happened when, admin actions, and a cancel with a reason for staff who may. */
function BookingDetail({ id, canCancel, onClose, onChanged }: { id: string; canCancel: boolean; onClose: () => void; onChanged: () => void }) {
  const t = useT();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => call<Detail>('admin_booking_detail', { p_ticket: id }).then(setD).catch((e) => setErr((e as Error).message)), [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const cancel = async () => {
    if (!d || !(await askConfirm(t('تلغي الحجز ده؟ الزبون والمحل هيوصلهم إشعار بالسبب.'), { title: t('إلغاء من الإدارة'), danger: true }))) return;
    setBusy(true); setErr(null);
    try { await call('admin_booking_cancel', { p_ticket: d.id, p_reason: why }); setWhy(''); await load(); onChanged(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const live = d && ['requested', 'booked', 'queued', 'called'].includes(d.status);
  return (
    <div className="sheet-back drawer-back" onClick={onClose}>
      <aside className="sheet drawer" role="dialog" aria-modal="true" aria-label={t('تفاصيل الحجز')} onClick={(e) => e.stopPropagation()}>
        <div className="between"><h2 className="h3">{t('تفاصيل الحجز')}</h2>
          <button type="button" className="btn sm ghost" onClick={onClose} aria-label={t('اقفل')}><Icon name="x" size={18} /></button></div>
        {err && <p className="err" role="alert">{err}</p>}
        {!d ? !err && <Loading /> : <>
          <div className="chips"><span className="pill">{t(BOOKING_STATUS[d.status] ?? d.status)}</span>{d.late && <span className="pill busy">{t('متأخر')}</span>}
            <button type="button" className="chip" onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: d.shop_id }))}><Icon name="info" size={14} />{d.shop}{d.shop_code != null && ` #${fmtCode(d.shop_code)}`}</button></div>
          <dl className="kv">
            {d.booking_no != null && <><dt>{t('رقم الحجز')}</dt><dd className="num">{d.booking_no}</dd></>}
            {d.no != null && <><dt>{t('رقم الدور')}</dt><dd className="num">#{d.no}</dd></>}
            <dt>{t('الزبون')}</dt><dd>{d.customer || '—'}{d.phone_last4 ? <span className="muted" dir="ltr"> ••{d.phone_last4}</span> : null}</dd>
            <dt>{t('الحلاق')}</dt><dd>{d.barber || '—'}</dd>
            <dt>{t('الخدمة')}</dt><dd>{d.services?.join('، ') || '—'}</dd>
            <dt>{t('نوع الحجز')}</dt><dd>{t(SOURCE[d.source] ?? d.source)}</dd>
            {d.scheduled_at && <><dt>{t('ميعاد الحجز')}</dt><dd>{date(d.scheduled_at)}</dd></>}
            {!!d.wait_min && <><dt>{t('انتظار متوقع')}</dt><dd className="num">{d.wait_min.toLocaleString(uiLocale())} {t('دقيقة')}</dd></>}
            {d.reason && <><dt>{t('السبب')}</dt><dd>{d.reason}</dd></>}
          </dl>
          {d.people.length > 1 && <p className="small">{t('مجموعة من {n} أشخاص', { n: d.people.length })}: {d.people.map((p) => `#${p.no} ${t(BOOKING_STATUS[p.status] ?? p.status)}`).join(' · ')}</p>}
          <h3 className="h4">{t('اللي حصل')}</h3>
          <ol className="grid gap-1 small">{d.timeline.map((x) => <li key={x.step} className="between"><span>{t(STEP[x.step] ?? x.step)}</span><time className="muted">{date(x.at)}</time></li>)}</ol>
          {d.admin_actions.length > 0 && <><h3 className="h4">{t('إجراءات الإدارة')}</h3>
            <ul className="grid gap-1 small">{d.admin_actions.map((a) => <li key={a.at}>{date(a.at)} · {a.by || t('النظام')}{a.reason ? ` · ${a.reason}` : ''}</li>)}</ul></>}
          {canCancel && live && <div className="grid gap-2">
            <h3 className="h4">{t('إلغاء من الإدارة')}</h3>
            <p className="small muted">{t('للضرورة بس (المحل مقفول، بلاغ، حجز وهمي). السبب بيوصل للزبون والمحل وبيتسجل.')}</p>
            <input className="input" maxLength={200} placeholder={t('سبب الإلغاء')} aria-label={t('سبب الإلغاء')} value={why} onChange={(e) => setWhy(e.target.value)} />
            <button type="button" className="btn sm danger" disabled={busy || why.trim().length < 5} onClick={() => void cancel()}>{t('الغي الحجز')}</button>
          </div>}
        </>}
      </aside>
    </div>
  );
}
