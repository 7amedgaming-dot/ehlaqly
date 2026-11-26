'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { call, hasSession, sb } from '@/lib/sb';
import { clock } from '@/lib/format';
import { useT } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';
import NotifyPrompt from '@/components/NotifyPrompt';
import { useLive } from '@/lib/live';
import { RateForm } from '@/components/RateVisit';

/** A calendar file for the appointment (opens in the phone calendar). */
function icsLink(at: string, shop: string) {
  const d = new Date(at); const e = new Date(d.getTime() + 30 * 60000);
  const f = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ehlaqly//ar', 'BEGIN:VEVENT', `UID:${f(d)}@ehlaqly.app`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(d)}`, `DTEND:${f(e)}`, `SUMMARY:حلاقة في ${shop}`, 'BEGIN:VALARM', 'TRIGGER:-PT60M', 'ACTION:DISPLAY', 'DESCRIPTION:ميعاد الحلاقة', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(body);
}

type T = { id: string; no: number | null; status: string; services: string[]; price: number; reject_reason: string | null; group_index: number | null; shop_id: string; name: string; scheduled_at: string | null };
type QueueRow = { id: string; no: number; start_min: number; mine: boolean };

const ACTIVE = ['queued', 'called', 'serving', 'done'];

/**
 * The customer's booking request on the live database. «قيد التأكيد» until the barber answers:
 * no ticket number and no wait time before that. After acceptance: numbers and the expected time.
 */
export default function RequestPage() {
  const t = useT();
  const [proposal, setProposal] = useState<string | null>(null);
  const [replying, setReplying] = useState(false);
  const { id } = useParams<{ id: string }>();
  const [tickets, setTickets] = useState<T[] | null>(null);
  const [shop, setShop] = useState<{ name: string; slug: string } | null>(null);
  const [starts, setStarts] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const [askCancel, setAskCancel] = useState(false);
  const [simple, setSimple] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [rated, setRated] = useState<boolean | null>(null);
  const alerted = useRef(false);

  const load = useCallback(async () => {
    try {
      if (!(await hasSession())) { setTickets([]); return; }
      const { data, error } = await sb().from('tickets')
        .select('id,no,status,services,price,reject_reason,group_index,shop_id,name,scheduled_at').eq('group_id', id).order('group_index');
      if (error) throw error;
      const rows = (data ?? []) as T[];
      setTickets(rows);
      setProposal(rows[0]?.status === 'requested'
        ? await call<string | null>('my_booking_time_offer', { p_request: id }).catch(() => null)
        : null);
      setNow(Date.now());
      if (rows[0]) {
        if (!shop) {
          const { data: s } = await sb().from('shops').select('name,slug').eq('id', rows[0].shop_id).maybeSingle();
          if (s) setShop(s);
          setSimple((await call<string>('shop_mode', { p_shop: rows[0].shop_id }).catch(() => 'system')) === 'simple');
        }
        if (!simple && rows.some((r) => r.status === 'queued')) {
          const st = await call<{ queue: QueueRow[] } | null>('shop_state', { p_shop: rows[0].shop_id });
          setStarts(Object.fromEntries((st?.queue ?? []).filter((q) => q.mine).map((q) => [q.id, q.start_min])));
        }
      }
    } catch {
      setErr('مقدرناش نجيب حالة الطلب. اتأكد من النت.');
    }
  }, [id, shop, simple]);

  useLive(load, [{ table: 'tickets', filter: `group_id=eq.${id}` }], 30000);

  // «دورك قرّب»: ring once when the turn is close (called, or about 10 minutes left).
  const near = !!tickets?.some((t) => t.status === 'called' || (t.status === 'queued' && starts[t.id] != null && starts[t.id] <= 10));
  useEffect(() => {
    if (!near || alerted.current) return;
    alerted.current = true;
    navigator.vibrate?.([300, 120, 300]);
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification('دورك قرّب', { body: 'اتحرك على المحل دلوقتي.', icon: '/icons/icon-192.png', tag: 'ehlaqly-turn' }); } catch { /* ignore */ }
    }
  }, [near]);
  const doneId = tickets?.find((t) => t.status === 'done' || t.status === 'paid')?.id;
  useEffect(() => {
    if (!doneId) return;
    void sb().from('reviews').select('ticket_id').eq('ticket_id', doneId).maybeSingle().then(({ data }) => setRated(!!data));
  }, [doneId]);

  const reply = async (accept: boolean) => {
    if (!proposal) return;
    setReplying(true); setErr(null);
    try {
      await call('my_booking_time_reply', { p_request: id, p_at: proposal, p_accept: accept });
      setProposal(null);
      await load();
    } catch (e) { setErr((e as Error).message); await load(); }
    finally { setReplying(false); }
  };

  const cancel = async () => {
    try { await call('cancel', { p_ticket: tickets![0].id }); setAskCancel(false); await load(); }
    catch (e) { setErr((e as Error).message); }
  };

  if (tickets === null) return <div className="c-pad"><div className="empty">بنجيب حالة طلبك...</div></div>;
  if (!tickets.length) {
    return <div className="c-pad"><div className="empty">مش لاقيين الطلب ده على الجهاز ده.<Link className="btn sm" href="/explore">شوف الحلاقين القريبين</Link></div></div>;
  }

  const status = tickets[0].status;
  const total = tickets.reduce((a, t) => a + t.price, 0);
  const shopLink = shop ? <Link className="btn ghost" href={`/s/${shop.slug}`}>احجز تاني في {shop.name}</Link> : null;

  return (
    <div className="c-pad">
      <h1 className="title">طلب الحجز</h1>
      {err && <p className="note warn" role="alert"><span>{err}</span></p>}
      {near && <div className="turn-alert" role="alert"><Icon name="bell" size={26} />دورك قرّب! اتحرك على المحل دلوقتي.</div>}
      {['requested', 'booked', 'queued'].includes(tickets[0].status) && <NotifyPrompt text="شغّل الإشعارات عشان نبلغك لما المحل يرد ولما دورك يقرّب." />}
      <div className="tk">
        <div><span className="eyebrow">في</span><b style={{ fontSize: 17 }}>{shop?.name ?? '...'}</b></div>

        {tickets[0].scheduled_at && ['requested', 'booked'].includes(status) && (
          <div className="sum-row"><span>الميعاد</span><b>{new Date(tickets[0].scheduled_at).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</b></div>
        )}

        {status === 'booked' && (
          <>
            <div className="big-ok"><Icon name="check" size={26} />المحل أكد ميعادك</div>
            <p className="muted">رقم دورك بيظهر هنا قبل ميعادك بربع ساعة، وهنفكرك قبل الميعاد بساعة.</p>
            {tickets[0].scheduled_at && <a className="btn ghost" href={icsLink(tickets[0].scheduled_at, shop?.name ?? 'المحل')} download="ehlaqly.ics"><Icon name="clock" size={18} />ضيفه لتقويم الموبايل</a>}
          </>
        )}

        {status === 'requested' && (
          <>
            {proposal && <div className="note grid gap-2">
              <b>{t('المحل اقترح ميعاد تاني')}</b>
              <span>{new Date(proposal).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</span>
              <div className="row">
                <button type="button" className="btn sm" disabled={replying} onClick={() => void reply(true)}>{t('وافق على الميعاد')}</button>
                <button type="button" className="btn sm ghost" disabled={replying} onClick={() => void reply(false)}>{t('ارفض الميعاد')}</button>
              </div>
            </div>}
            <div className="pending-mark"><Icon name="clock" size={30} /><b>قيد التأكيد</b></div>
            <p className="muted">بعتنا طلبك للحلاق. أول ما يقبله هيظهرلك رقم دورك والوقت المتوقع. {tickets[0].scheduled_at ? 'لو ما ردش خلال ساعة هنبلغك.' : 'لو ما ردش خلال 10 دقايق هنبلغك.'}</p>
          </>
        )}

        {ACTIVE.includes(status) && (
          <>
            <div className="big-ok"><Icon name="check" size={26} />المحل قبل حجزك</div>
            <div className="grid gap-2">
              {tickets.filter((t) => ACTIVE.includes(t.status)).map((t) => (
                <div key={t.id} className="between req-row">
                  <span>{tickets.length > 1 ? `الفرد ${t.group_index}` : 'رقمك'}</span>
                  <b className="tk-num num" style={{ fontSize: 40 }}>#{t.no}</b>
                  <span className="muted small">
                    {t.status === 'queued' && simple ? 'المحل هيكلمك على رقمك' : t.status === 'queued' ? (starts[t.id] != null ? `الكرسي حوالي ${clock(now + starts[t.id] * 60000)}` : 'في الدور')
                      : t.status === 'called' ? 'دورك جه! روح المحل' : t.status === 'serving' ? 'بتحلق دلوقتي' : 'خلصت'}
                  </span>
                </div>
              ))}
            </div>
            <p className="muted small">الوقت تقريبي وبيتغير مع حركة المحل.</p>
          </>
        )}

        {status === 'rejected' && (
          <>
            <div className="big-no"><Icon name="x" size={26} />المحل مش هيقدر ياخد الحجز</div>
            {tickets[0].reject_reason && <p>السبب: {tickets[0].reject_reason}</p>}
          </>
        )}
        {status === 'expired' && <div className="big-no"><Icon name="clock" size={26} />المحل ما ردش على الطلب</div>}
        {status === 'cancelled' && <div className="big-no"><Icon name="x" size={26} />الطلب اتلغى</div>}
        {status === 'paid' && <div className="big-ok"><Icon name="check" size={26} />خلصت. نعيمًا!</div>}

        <div className="sum-row"><span>{tickets.length > 1 ? `${tickets.length} أفراد` : 'الحساب'}</span><b className="num">{total} جنيه</b></div>
      </div>

      {(status === 'requested' || status === 'booked' || status === 'queued') && (askCancel ? (
        <div className="note busy" style={{ display: 'grid', gap: 8 }}>
          <span>متأكد إنك عايز تلغي {status === 'requested' ? 'الطلب' : status === 'booked' ? 'الميعاد' : 'الحجز'}؟</span>
          <div className="actions two">
            <button className="btn danger" onClick={cancel}>أيوه الغي</button>
            <button className="btn ghost" onClick={() => setAskCancel(false)}>لا</button>
          </div>
        </div>
      ) : <button className="btn ghost" onClick={() => setAskCancel(true)}><Icon name="x" size={20} />الغي {status === 'requested' ? 'الطلب' : status === 'booked' ? 'الميعاد' : 'الحجز'}</button>)}
      {doneId && rated === false && <RateForm ticketId={doneId} shop={shop?.name} onDone={() => setRated(true)} />}
      {['rejected', 'expired', 'cancelled', 'paid'].includes(status) && (
        <div className="actions">
          <Link className="btn" href="/explore">شوف حلاقين تانيين قريبين</Link>
          {shopLink}
        </div>
      )}
    </div>
  );
}
