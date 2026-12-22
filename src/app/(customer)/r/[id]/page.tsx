'use client';
import { uiLocale } from '@/lib/i18n';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { rebookLink } from '@/lib/rebook';
import NoShowObjection from '@/components/NoShowObjection';
import LateNotice from '@/components/LateNotice';
import { call, hasSession, sb } from '@/lib/sb';
import { bookingWhatsApp } from '@/lib/phone';
import { clock } from '@/lib/format';
import { svcLabel } from '@/lib/catalog';
import { ticketEstimate } from '@/components/ticket-details';
import Icon from '@/components/Icon';
import NotifyPrompt from '@/components/NotifyPrompt';
import { useLive } from '@/lib/live';
import { MyVisitReview, RateForm } from '@/components/RateVisit';
import BookingChat, { useBookingChatBadges } from '@/components/BookingChat';
import { useT } from '@/lib/prefs-context';
import IosBookingActions from '@/components/IosBookingActions';
import BookingTicketDetails from '@/components/BookingTicketDetails';
import type { TicketStatus } from '@/lib/types';

/** A calendar file for the appointment (opens in the phone calendar). */
function icsLink(at: string, shop: string) {
  const d = new Date(at); const e = new Date(d.getTime() + 30 * 60000);
  const f = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ehlaqly//ar', 'BEGIN:VEVENT', `UID:${f(d)}@ehlaqly.app`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(d)}`, `DTEND:${f(e)}`, `SUMMARY:حلاقة في ${shop}`, 'BEGIN:VALARM', 'TRIGGER:-PT60M', 'ACTION:DISPLAY', 'DESCRIPTION:ميعاد الحلاقة', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(body);
}

type T = { confirmed_at?: string | null; arrival?: 'on_way' | 'arrived' | null; id: string; no: number | null; booking_no?: number | null; status: TicketStatus; services: string[]; price: number; reject_reason: string | null; checkout_managed?: boolean; group_index: number | null; shop_id: string; name: string; scheduled_at: string | null; proposed_at?: string | null; preferred_chair_id: string | null };
type QueueRow = { id: string; no: number; start_min: number | null; chair_id: string | null; mine: boolean };
type TicketShop = { name: string; shop_code?: number | null; slug: string; area: string; lat: number | null; lng: number | null; phone: string | null; chat_open: boolean };

const CANCELLABLE = ['requested', 'booked', 'queued', 'called'];
const ACTIVE = ['queued', 'called', 'serving', 'done'];
const ONGOING = [...ACTIVE, 'requested', 'booked'];

/**
 * The customer's booking request on the live database. «قيد التأكيد» until the barber answers:
 * no ticket number and no wait time before that. After acceptance: numbers and the expected time.
 */
export default function RequestPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const [tickets, setTickets] = useState<T[] | null>(null);
  const [shop, setShop] = useState<{ name: string; slug: string } | null>(null);
  const [ticketShop, setTicketShop] = useState<TicketShop | null>(null);
  const badges = useBookingChatBadges(ticketShop?.chat_open ? [id] : []);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [barbers, setBarbers] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [askCancel, setAskCancel] = useState<false | 'cancel' | 'change'>(false);
  const router = useRouter();
  const [simple, setSimple] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [rated, setRated] = useState<boolean | null>(null);
  const [chatFromLink, setChatFromLink] = useState(false);
  const [arrivalBusy, setArrivalBusy] = useState(false);
  useEffect(() => { setChatFromLink(new URLSearchParams(location.search).get('chat') === '1'); }, []);

  const load = useCallback(async () => {
    try {
      if (!(await hasSession())) { setTickets([]); setTicketShop(null); return; }
      const columns = 'id,no,booking_no,status,services,price,reject_reason,group_index,shop_id,name,scheduled_at,proposed_at,preferred_chair_id';
      const result = await sb().from('tickets')
        .select(`${columns},checkout_managed,confirmed_at,arrival`).eq('group_id', id).order('group_index');
      // The app and migration deploy independently, so keep the ticket available during rollout.
      const { data, error } = result.error?.code === '42703' || result.error?.code === 'PGRST204'
        ? await sb().from('tickets').select(columns).eq('group_id', id).order('group_index')
        : result;
      if (error) throw error;
      const rows = (data ?? []) as T[];
      setErr(null);
      setTickets(rows);
      setTicketShop(rows.length ? await call<TicketShop | null>('booking_ticket_info', { p_group: id }).catch(() => null) : null);
      setNow(Date.now());
      const first = rows[0];
      if (!first) { setQueue([]); setBarbers({}); return; }
      const scope = { p_shop: first.shop_id };
      if (!shop) {
        const { data: shopInfo } = await sb().from('shops').select('name,slug').eq('id', first.shop_id).maybeSingle();
        if (shopInfo) setShop(shopInfo);
      }
      if (!rows.some((row) => row.status === 'queued' || row.preferred_chair_id)) {
        setQueue([]); setBarbers({}); return;
      }
      const [mode, state] = await Promise.all([
        call<string>('shop_mode', scope).catch(() => null),
        call<{ queue: QueueRow[]; chairs: { id: string; barber: string }[] } | null>('shop_state', scope).catch(() => null),
      ]);
      // a failed refresh keeps the last known queue: never «قدامك 0» because the network dropped
      if (mode === null || (mode === 'system' && !state)) return;
      setSimple(mode === 'simple');
      setQueue(mode === 'system' ? state?.queue ?? [] : []);
      setBarbers(Object.fromEntries((state?.chairs ?? []).map((chair) => [chair.id, chair.barber])));

    } catch {
      setErr(t('مقدرناش نجيب حالة الطلب. اتأكد من النت.'));
    }
  }, [id, shop, t]);

  useLive(load, [{ table: 'tickets', filter: `group_id=eq.${id}` }], 30000);

  const called = tickets?.some((row) => row.status === 'called');
  // decision 69: the live queue count is only for shops that run a queue (not «محل بسيط»); their bookings keep number and time
  const near = !simple && tickets?.some((row) => {
    const estimate = ticketEstimate(queue, row.id);
    return row.status === 'queued' && estimate !== null && estimate.minutes <= 10;
  });
  const doneId = tickets?.find((t) => t.status === 'done' || t.status === 'paid')?.id;
  useEffect(() => {
    if (!doneId) return;
    void sb().from('reviews').select('ticket_id').eq('ticket_id', doneId).maybeSingle().then(({ data }) => setRated(!!data));
  }, [doneId]);

  // «غيّر الحجز» = cancel this one, then book again on the shop page with the same services (today's prices)
  const cancellableTicket = tickets?.find((row) => CANCELLABLE.includes(row.status));
  const cancel = async () => {
    if (!cancellableTicket || !tickets) return;
    const change = askCancel === 'change';
    try {
      await call('cancel', { p_ticket: cancellableTicket.id }); setAskCancel(false);
      if (change && shop) { router.push(rebookLink(shop.slug, tickets.map((x) => x.services))); return; }
      await load();
    } catch (e) { setErr((e as Error).message); }
  };

  if (tickets === null) return <div className="c-pad">
    {err ? <div className="empty"><p role="alert">{err}</p><button className="btn sm" onClick={() => void load()}>{t('جرّب تاني')}</button></div>
      : <div className="empty" role="status">{t('بنجيب حالة طلبك...')}</div>}
  </div>;
  if (!tickets.length) {
    return <div className="c-pad"><div className="empty">{t('مش لاقيين الطلب ده على الجهاز ده.')}<Link className="btn sm" href="/explore">{t('شوف الحلاقين القريبين')}</Link></div></div>;
  }

  const inProgress = tickets.find((row) => ONGOING.includes(row.status) && !(row.status === 'done' && row.checkout_managed));
  const finishedAtCheckout = !inProgress && tickets.some((row) => row.status === 'done' && row.checkout_managed);
  const status = inProgress?.status ?? (finishedAtCheckout ? 'done' : tickets[0].status);
  const whatsapp = bookingWhatsApp(ticketShop?.phone);
  // «أنا في الطريق» / «وصلت المحل»: a confirmed booking, from 3 hours before its time (or a queue turn)
  const arrival = tickets.find((row) => row.arrival === 'arrived')?.arrival ?? tickets.find((row) => row.arrival)?.arrival ?? null;
  const canArrive = ['booked', 'queued', 'called'].includes(status)
    && (!tickets[0].scheduled_at || new Date(tickets[0].scheduled_at).getTime() - now < 3 * 3600_000);
  const arrive = async (state: 'on_way' | 'arrived') => {
    setArrivalBusy(true);
    try { await call('booking_arrival', { p_group: id, p_state: state }); await load(); }
    catch (e) { setErr((e as Error).message); }
    finally { setArrivalBusy(false); }
  };
  const total = tickets.reduce((a, t) => a + t.price, 0);
  const unpriced = tickets.some((ticket) => !ticket.services.length);
  const priceLabel = `${total} ${t('جنيه')}`;
  const deferredPrice = t('السعر يتحدد في المحل');
  const shopLink = shop ? <Link className="btn ghost" href={rebookLink(shop.slug, tickets.map((x) => x.services))}>{t('احجز تاني في')} {t(shop.name)}</Link> : null;

  return (
    <div className="c-pad">
      <h1 className="title">{t('تذكرة الحجز')}</h1>
      {err && <p className="note warn" role="alert"><span>{err}</span></p>}
      {(called || near) && <div className="turn-alert" role="status"><Icon name="bell" size={26} />{t(called ? 'دورك جه!' : 'دورك قرّب! اتحرك على المحل دلوقتي.')}</div>}
      <BookingTicketDetails reference={id} bookingNo={tickets[0].booking_no} customer={tickets[0].name} people={tickets.length} shop={ticketShop?.name ?? shop?.name ?? '…'} shopCode={ticketShop?.shop_code}
        area={ticketShop?.area} lat={ticketShop?.lat ?? null} lng={ticketShop?.lng ?? null} appointment={tickets[0].scheduled_at} turn={tickets.length === 1 ? tickets[0].no : null} />
      <section className="card grid gap-2" aria-label={t('الخدمات')}>
        {tickets.map((row) => <div key={row.id} className="grid gap-1">
          {tickets.length > 1 && <b>{t('الفرد {group_index}', { group_index: row.group_index })}</b>}
          {row.status === 'cancelled' && tickets.length > 1 && <span className="muted small">{t('الطلب اتلغى')}{row.reject_reason && ` · ${row.reject_reason}`}</span>}
          <span>{row.services.length ? row.services.map((key) => t(svcLabel(key))).join(' + ') : t('الخدمة تتحدد في المحل')}</span>
          {!row.services.length && <span className="small muted">{deferredPrice}</span>}
          {row.preferred_chair_id && barbers[row.preferred_chair_id] && <span className="small muted">{t('الحلاق المختار')} · {barbers[row.preferred_chair_id]}</span>}
        </div>)}
      </section>
      {['requested', 'booked', 'queued'].includes(tickets[0].status) && <NotifyPrompt text={t('شغّل الإشعارات عشان نبلغك لما المحل يرد ولما دورك يقرّب.')} />}
      <div className="tk">
        {status === 'booked' && (
          <>
            <div className="big-ok"><Icon name="check" size={26} />{t('المحل أكد ميعادك')}</div>
            <p className="muted">{t('رقم دورك بيظهر هنا قبل ميعادك بربع ساعة، وهنفكرك قبل الميعاد بساعة.')}</p>
            {tickets[0].scheduled_at && <a className="btn ghost" href={icsLink(tickets[0].scheduled_at, shop?.name ?? 'المحل')} download="ehlaqly.ics"><Icon name="clock" size={18} />{t('ضيفه لتقويم الموبايل')}</a>}
          </>
        )}

        {status === 'requested' && tickets[0].proposed_at && (
          <div className="card grid gap-2">
            <b className="row"><Icon name="clock" size={22} />{t('المحل اقترح ميعاد تاني')}</b>
            <span>{new Date(tickets[0].proposed_at).toLocaleString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</span>
            <span className="muted small">{t('لو وافقت، الحجز بيتأكد على طول. لو ما رديتش خلال 30 دقيقة الطلب بيتقفل.')}</span>
            <div className="actions two">
              <button className="btn" onClick={() => void call('customer_answer_proposal', { p_request: id, p_accept: true }).then(load).catch((e) => setErr((e as Error).message))}><Icon name="check" size={20} />{t('موافق')}</button>
              <button className="btn ghost" onClick={() => void call('customer_answer_proposal', { p_request: id, p_accept: false }).then(load).catch((e) => setErr((e as Error).message))}>{t('مش مناسبني')}</button>
            </div>
          </div>
        )}
        {status === 'requested' && !tickets[0].proposed_at && (
          <>
            <div className="pending-mark"><Icon name="clock" size={30} /><b>{t('قيد التأكيد')}</b></div>
            <p className="muted">{t('بعتنا طلبك للحلاق. أول ما يقبله هيظهرلك رقم دورك والوقت المتوقع، ولو ما ردش هنبلغك.')}</p>
          </>
        )}

        {ACTIVE.includes(status) && !finishedAtCheckout && (
          <>
            <div className="big-ok"><Icon name="check" size={26} />{t('المحل قبل حجزك')}</div>
            <div className="grid gap-2">
              {tickets.filter((row) => ACTIVE.includes(row.status)).map((row) => {
                const estimate = ticketEstimate(queue, row.id);
                return (
                <div key={row.id} className="between req-row">
                  {tickets.length > 1 && <span>{t('الفرد {group_index}', { group_index: row.group_index })}</span>}
                  {tickets.length > 1 && row.no != null && row.no > 0 && <b className="tk-num num" style={{ fontSize: 40 }}>#{row.no}</b>}
                  <span className="muted small">
                    {row.status === 'queued' && simple ? t('المحل هيكلمك على رقمك') : row.status === 'queued' ? (estimate ? t('الكرسي حوالي {v0}', { v0: clock(now + estimate.minutes * 60000) }) : t('وقت الانتظار لسه مش متاح'))
                      : row.status === 'called' ? t('دورك جه! روح المحل') : row.status === 'serving' ? t('بتحلق دلوقتي') : row.status === 'cancelled' ? t('الطلب اتلغى') : t('خلصت')}
                  </span>
                  {!simple && row.status === 'queued' && estimate?.ahead != null && <span className="small muted">{t('قدامك {count} في دور الكرسي', { count: estimate.ahead })}</span>}
                </div>
              ); })}
            </div>
            <p className="muted small">{t('الوقت تقريبي وبيتغير مع حركة المحل.')}</p>
          </>
        )}

        {status === 'rejected' && (
          <>
            <div className="big-no"><Icon name="x" size={26} />{t('المحل مش هيقدر ياخد الحجز')}</div>
            {tickets[0].reject_reason && <p>{t('السبب:')} {tickets[0].reject_reason}</p>}
          </>
        )}
        {status === 'no_show' && <div className="big-no"><Icon name="alert" size={26} />{t('المحل سجّل إنك مجتش')}</div>}
        {status === 'expired' && <div className="big-no"><Icon name="clock" size={26} />{t('المحل ما ردش على الطلب')}</div>}
        {status === 'cancelled' && <>
          <div className="big-no"><Icon name="x" size={26} />{t('الطلب اتلغى')}</div>
          {tickets.length === 1 && tickets[0].reject_reason && <p>{t('السبب:')} {tickets[0].reject_reason}</p>}
        </>}
        {(status === 'paid' || finishedAtCheckout) && <div className="big-ok"><Icon name="check" size={26} />{t('خلصت. نعيمًا!')}</div>}

        <div className="sum-row"><span>{tickets.length > 1 ? t('{length} أفراد', { length: tickets.length }) : t('الحساب')}</span><b className="num">{unpriced ? (total ? `${priceLabel} + ${deferredPrice}` : deferredPrice) : priceLabel}</b></div>
      </div>

      {ticketShop?.phone && <a className="btn ghost" href={`tel:${ticketShop.phone}`}><Icon name="phone" size={20} />{t('اتصل بالمحل')}</a>}
      {whatsapp && <a className="btn ghost" href={whatsapp} target="_blank" rel="noreferrer"><Icon name="chat" size={20} />{t('واتساب')}</a>}
      <IosBookingActions ticket={id} />
      {['booked', 'queued', 'called'].includes(status) && <LateNotice group={id} />}
      {['requested', 'booked', 'queued', 'called', 'serving'].includes(status) && <ShareBooking group={id} />}
      {canArrive && arrival !== 'arrived' && <div className={`actions${arrival === 'on_way' ? '' : ' two'}`}>
        {arrival !== 'on_way' && <button type="button" className="btn ghost" disabled={arrivalBusy} onClick={() => void arrive('on_way')}>🚶 {t('أنا في الطريق')}</button>}
        <button type="button" className="btn ghost" disabled={arrivalBusy} onClick={() => void arrive('arrived')}>📍 {t('وصلت المحل')}</button>
      </div>}
      {arrival && <p className="muted small" role="status">{t(arrival === 'arrived' ? 'المحل عارف إنك وصلت.' : 'المحل عارف إنك في الطريق.')}</p>}
      {(ticketShop?.chat_open || tickets.some((row) => row.confirmed_at)) && <BookingChat group={id} unread={badges[id] ?? 0} startOpen={chatFromLink} onChange={() => void load()} />}

      {cancellableTicket && (askCancel ? (
        <div className="note busy" style={{ display: 'grid', gap: 8 }}>
          <span>{askCancel === 'change'
            ? t('التغيير بيلغي الحجز ده، وبعدين تختار الميعاد أو الخدمات الجديدة وتبعت طلب جديد بأسعار النهارده. نكمل؟')
            : t('متأكد إنك عايز تلغي {v0}؟', { v0: status === 'requested' ? 'الطلب' : status === 'booked' ? 'الميعاد' : 'الحجز' })}</span>
          <div className="actions two">
            <button className="btn danger" onClick={cancel}>{askCancel === 'change' ? t('أيوه، غيّر') : t('أيوه الغي')}</button>
            <button className="btn ghost" onClick={() => setAskCancel(false)}>{t('لا')}</button>
          </div>
        </div>
      ) : (
        <div className={`actions${status === 'queued' || status === 'called' ? '' : ' two'}`}>
          {(status === 'requested' || status === 'booked') && shop && <button className="btn ghost" onClick={() => setAskCancel('change')}><Icon name="clock" size={20} />{t('غيّر الحجز')}</button>}
          <button className="btn ghost" onClick={() => setAskCancel('cancel')}><Icon name="x" size={20} />{t('الغي')} {status === 'requested' ? t('الطلب') : status === 'booked' ? t('الميعاد') : t('الحجز')}</button>
        </div>
      ))}
      {doneId && rated === false && <RateForm ticketId={doneId} shop={t(shop?.name)} onDone={() => setRated(true)} />}
      {doneId && rated === true && <MyVisitReview ticketId={doneId} />}
      {status === 'no_show' && <NoShowObjection booking={id} />}
      {(['rejected', 'expired', 'cancelled', 'no_show', 'paid'].includes(status) || finishedAtCheckout) && (
        <div className="actions">
          <Link className="btn" href="/explore">{t('شوف حلاقين تانيين قريبين')}</Link>
          {shopLink}
        </div>
      )}
    </div>
  );
}


/**
 * Share the booking (Ehlaqly 2.0 decision 89): a view-only link with the shop, the time and the state; no name,
 * phone or price, and no action. It ends by itself; «وقّف الرابط» stops it now.
 */
function ShareBooking({ group }: { group: string }) {
  const t = useT();
  const [link, setLink] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const share = async () => {
    setMsg(null);
    try {
      const s = await call<{ token: string }>('booking_share_create', { p_group: group });
      const url = `${location.origin}/share/${s.token}`;
      setLink(url);
      if (navigator.share) { await navigator.share({ title: t('حجزي على احلقلي'), url }).catch(() => undefined); }
      else { await navigator.clipboard?.writeText(url); setMsg({ ok: true, t: t('الرابط اتنسخ.') }); }
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const stop = async () => {
    try { await call('booking_share_revoke', { p_group: group }); setLink(null); setMsg({ ok: true, t: t('الرابط اتوقف.') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <div className="grid gap-1">
      <div className={`actions${link ? ' two' : ''}`}>
        <button type="button" className="btn ghost" onClick={() => void share()}><Icon name="share" size={20} />{t('شارك الحجز')}</button>
        {link && <button type="button" className="btn ghost" onClick={() => void stop()}>{t('وقّف الرابط')}</button>}
      </div>
      {link && <span className="small muted">{t('اللي معاه الرابط يشوف المحل والميعاد بس، من غير اسمك أو رقمك.')}</span>}
      {msg && <p className={`small ${msg.ok ? 'muted' : 'err'}`} role="status">{msg.t}</p>}
    </div>
  );
}
