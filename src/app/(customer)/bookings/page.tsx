'use client';
import { fmtCode, uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, hasSession, sb, sbAvailable } from '@/lib/sb';
import { myBookings } from '@/lib/my-bookings';
import { useLive } from '@/lib/live';
import { svcList } from '@/lib/catalog';
import { rebookLink } from '@/lib/rebook';
import { ticketEstimate, ticketMap } from '@/components/ticket-details';
import NoShowObjection from '@/components/NoShowObjection';
import LateNotice from '@/components/LateNotice';
import type { TicketStatus } from '@/lib/types';

type Tab = 'upcoming' | 'past' | 'cancelled';
type Booking = {
  request_id: string; booking_no?: number | null; shop: string; shop_code?: number | null; slug: string; area: string; people: number; status: TicketStatus;
  tab: 'upcoming' | 'in_progress' | 'completed' | 'cancelled';
  numbers: number[]; services: string[][]; styles: (string | null)[]; barber: string | null; price: number;
  scheduled_at: string | null; requested_at: string; finished_at: string | null; reject_reason: string | null;
};
// «شغالة» (in the chair now) shows with the upcoming ones: the booking is still going on.
const TABS: { k: Tab; l: string; i: string; of: Booking['tab'][] }[] = [
  { k: 'upcoming', l: 'القادمة', i: 'clock', of: ['in_progress', 'upcoming'] },
  { k: 'past', l: 'السابقة', i: 'check', of: ['completed'] },
  { k: 'cancelled', l: 'الملغاة', i: 'x', of: ['cancelled'] },
];
const tabOf = (b: Booking): Tab => TABS.find((x) => x.of.includes(b.tab))?.k ?? 'cancelled';
// «مؤكد» only once the shop really accepted (booked / queued); a request still waiting says so.
const STATUS: Record<string, { t: string; c: string }> = {
  requested: { t: 'قيد التأكيد', c: 'warn' }, booked: { t: 'مؤكد', c: 'ok' }, queued: { t: 'مؤكد', c: 'ok' },
  called: { t: 'دورك جه', c: 'busy' }, serving: { t: 'بتحلق دلوقتي', c: 'app' }, done: { t: 'خلصت', c: 'ok' }, paid: { t: 'خلصت', c: 'ok' },
  cancelled: { t: 'اتلغى', c: 'off' }, rejected: { t: 'المحل اعتذر', c: 'off' }, expired: { t: 'المحل ما ردش', c: 'off' }, no_show: { t: 'مجتش', c: 'off' },
};
const CANCELLABLE = ['requested', 'booked', 'queued', 'called'];
const LATE = ['booked', 'queued', 'called'];
const when = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/** «حجوزاتي»: every real booking of the signed-in customer, live, in three tabs (Ehlaqly 2.0 decision 85). */
export default function MyBookings() {
  const t = useT();
  const [signed, setSigned] = useState<boolean | null>(null);
  const [list, setList] = useState<Booking[] | null>(null);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (!sbAvailable) { setSigned(false); return; } void hasSession().then(setSigned); }, []);
  const load = useCallback(async () => {
    if (!signed) return;
    try { setList(await myBookings<Booking>()); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, [signed]);
  useLive(load, [{ table: 'mine' }], 30000, !!signed);   // loads at once when signed in, then live
  // open on the tab that has something, the first time
  useEffect(() => {
    if (!list) return;
    if (!list.some((b) => tabOf(b) === 'upcoming')) {
      const first = TABS.find((x) => list.some((b) => tabOf(b) === x.k));
      if (first) setTab(first.k);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list === null]);

  if (signed === null) return <div className="c-pad"><div className="empty" aria-busy="true">{t('بنفتح...')}</div></div>;
  if (!signed) {
    return (
      <div className="c-pad">
        <h1 className="title">{t('حجوزاتي')}</h1>
        <div className="empty-ico"><Icon name="ticket" size={40} /><span>{t('ادخل بحسابك عشان تشوف حجوزاتك.')}</span>
          <Link className="btn sm" href="/login?as=customer&next=/bookings">{t('دخول')}</Link></div>
      </div>
    );
  }
  const shown = (list ?? []).filter((b) => tabOf(b) === tab);
  const count = (k: Tab) => (list ?? []).filter((b) => tabOf(b) === k).length;

  return (
    <div className="c-pad">
      <h1 className="title">{t('حجوزاتي')}</h1>
      <div className="seg-tabs sm" role="tablist">
        {TABS.map((x) => (
          <button key={x.k} role="tab" aria-selected={tab === x.k} className={tab === x.k ? 'on' : undefined} onClick={() => setTab(x.k)}>
            {t(x.l)}{count(x.k) ? <span className="num"> ({count(x.k).toLocaleString(uiLocale())})</span> : null}
          </button>
        ))}
      </div>
      {err && <p className="err">{err}</p>}
      {!list ? <div className="empty" aria-busy="true">{t('بنجيب حجوزاتك...')}</div>
        : !shown.length ? (
          <div className="empty-ico"><Icon name="ticket" size={40} />
            <span>{tab === 'upcoming' ? t('مفيش حجوزات جاية.') : tab === 'past' ? t('لسه مفيش زيارات خلصت.') : t('مفيش حجوزات اتلغت.')}</span>
            {tab === 'upcoming' && <Link className="btn sm" href="/explore">{t('احجز دلوقتي')}</Link>}
          </div>
        ) : shown.map((b) => tab === 'upcoming'
          ? <UpcomingCard key={b.request_id} b={b} onChange={load} />
          : <PastCard key={b.request_id} b={b} />)}
    </div>
  );
}

function Head({ b }: { b: Booking }) {
  const t = useT();
  const st = STATUS[b.status] ?? { t: b.status, c: 'off' };
  return (
    <div className="between">
      <b className="row"><Icon name="store" size={18} />{b.shop}{b.shop_code != null && <span className="muted small">{t('كود المحل {code}', { code: fmtCode(b.shop_code) })}</span>}</b>
      <span className={`pill ${st.c}`}>{t(st.t)}</span>
    </div>
  );
}

type Extra = { map: string | null; ahead: number | null; minutes: number | null; ticket: string | null };

/** A booking still going on: big booking number, the queue ahead and the expected wait, and the three actions. */
function UpcomingCard({ b, onChange }: { b: Booking; onChange: () => Promise<void> }) {
  const t = useT();
  const [extra, setExtra] = useState<Extra | null>(null);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // the same sources as the booking page (/r/…): the group's tickets, the shop's place, and the live queue
  const loadExtra = useCallback(async () => {
    try {
      const { data } = await sb().from('tickets').select('id,status,shop_id').eq('group_id', b.request_id).order('group_index');
      const rows = (data ?? []) as { id: string; status: string; shop_id: string }[];
      const info = await call<{ lat: number | null; lng: number | null } | null>('booking_ticket_info', { p_group: b.request_id }).catch(() => null);
      let ahead: number | null = null; let minutes: number | null = null; let failed = false;
      const queued = rows.find((r) => r.status === 'queued');
      if (queued) {
        const scope = { p_shop: queued.shop_id };
        const [mode, state] = await Promise.all([
          call<string>('shop_mode', scope).catch(() => null),
          call<{ queue: { id: string; start_min: number | null; chair_id: string | null; mine: boolean }[] } | null>('shop_state', scope).catch(() => null),
        ]);
        failed = mode === null || (mode === 'system' && !state);
        const est = mode === 'system' && state ? ticketEstimate(state.queue ?? [], queued.id) : null;
        if (est) { ahead = est.ahead; minutes = est.minutes; }
      }
      // a failed refresh keeps the last known place in the queue: never «قدامك 0» because the network dropped
      setExtra((prev) => ({ map: ticketMap(info?.lat ?? null, info?.lng ?? null) ?? prev?.map ?? null,
        ahead: failed ? prev?.ahead ?? null : ahead, minutes: failed ? prev?.minutes ?? null : minutes,
        ticket: rows.find((r) => CANCELLABLE.includes(r.status))?.id ?? null }));
    } catch { setExtra((prev) => prev ?? { map: null, ahead: null, minutes: null, ticket: null }); }
  }, [b.request_id]);
  useEffect(() => { void loadExtra(); }, [loadExtra, b.status]);

  const cancel = async () => {
    if (!extra?.ticket) return;
    setBusy(true); setErr(null);
    try { await call('cancel', { p_ticket: extra.ticket }); setAsk(false); await onChange(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const keys = [...new Set(b.services.flat())];

  return (
    <article className="card grid gap-2 booking-card bk-up">
      <Head b={b} />
      {b.booking_no != null && (
        <div className="bk-no"><span className="small muted">{t('رقم الحجز')}</span><strong className="num">{b.booking_no.toLocaleString(uiLocale())}</strong></div>
      )}
      {(extra?.ahead != null || extra?.minutes != null) && (
        <div className="bk-stats">
          {extra.ahead != null && <div><span className="small muted">{t('قبلك في الدور')}</span><b className="num">{extra.ahead.toLocaleString(uiLocale())}</b></div>}
          {extra.minutes != null && <div><span className="small muted">{t('الانتظار المتوقع')}</span>
            <b className="num">{extra.minutes > 0 ? t('{v0} دقيقة', { v0: extra.minutes.toLocaleString(uiLocale()) }) : t('دلوقتي')}</b></div>}
        </div>
      )}
      <span className="small muted">{b.scheduled_at ? t('ميعاد: {v0}', { v0: when(b.scheduled_at) }) : t('اتطلب: {v0}', { v0: when(b.requested_at) })}{b.barber ? t(' · الحلاق: {barber}', { barber: b.barber }) : ''}</span>
      <span className="small">{b.people > 1 ? t('{people} أفراد', { people: b.people }) + ' · ' : ''}{keys.length ? svcList(keys, t) : t('بتتحدد مع الحلاق')}</span>
      <Link className="btn ghost" href={`/r/${b.request_id}`}><Icon name="ticket" size={18} />{t('تفاصيل الحجز')}</Link>
      {ask ? (
        <div className="card grid gap-2" role="alertdialog" aria-label={t('إلغاء الحجز')}>
          <b>{t('متأكد إنك عايز تلغي الحجز؟')}</b>
          <div className="actions two">
            <button type="button" className="btn danger" disabled={busy} onClick={() => void cancel()}>{t('أيوه الغي')}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setAsk(false)}>{t('لأ')}</button>
          </div>
        </div>
      ) : (
        <div className="bk-actions">
          {extra?.map && <a className="btn ghost sm" href={extra.map} target="_blank" rel="noopener noreferrer"><Icon name="pin" size={18} />{t('اللوكيشن')}</a>}
          {LATE.includes(b.status) && <LateNotice group={b.request_id} label={t('هتأخر شوية')} />}
          {LATE.includes(b.status) && <Link className="btn ghost sm" href={`/r/${b.request_id}?chat=1`}><Icon name="chat" size={18} />{t('تواصل مع الحلاق')}</Link>}
          {extra?.ticket && <button type="button" className="btn ghost sm bk-cancel" onClick={() => setAsk(true)}><Icon name="x" size={18} />{t('إلغاء الحجز')}</button>}
        </div>
      )}
      {err && <p className="err small" role="alert">{err}</p>}
    </article>
  );
}

/** A finished or cancelled booking: what it was, and «احجز تاني». */
function PastCard({ b }: { b: Booking }) {
  const t = useT();
  const keys = [...new Set(b.services.flat())];
  return (
    <article className="card grid gap-2 booking-card">
      <Head b={b} />
      {b.booking_no != null && <span className="small">{t('رقم الحجز')} <strong className="num">{b.booking_no.toLocaleString(uiLocale())}</strong></span>}
      <span className="small muted">{b.scheduled_at ? t('ميعاد: {v0}', { v0: when(b.scheduled_at) }) : t('اتطلب: {v0}', { v0: when(b.requested_at) })}{b.barber ? t(' · الحلاق: {barber}', { barber: b.barber }) : ''}</span>
      <span className="small">{b.people > 1 ? t('{people} أفراد', { people: b.people }) + ' · ' : ''}{keys.length ? svcList(keys, t) : t('بتتحدد مع الحلاق')}</span>
      <div className="between">
        <span className="num"><b>{b.price.toLocaleString(uiLocale())}</b> {t('جنيه')}</span>
        {b.numbers.length > 0 && <span className="num tk-mini">{t('رقم')} {b.numbers.map((n) => `#${n}`).join(' و')}</span>}
      </div>
      {b.reject_reason && <span className="small muted">{t('السبب:')} {b.reject_reason}</span>}
      {b.status === 'no_show' && <NoShowObjection booking={b.request_id} />}
      <div className="actions two">
        <Link className="btn ghost" href={`/r/${b.request_id}`}><Icon name="ticket" size={18} />{t('التفاصيل')}</Link>
        <Link className="btn" href={rebookLink(b.slug, b.services)}><Icon name="plus" size={18} />{t('احجز تاني')}</Link>
      </div>
    </article>
  );
}
