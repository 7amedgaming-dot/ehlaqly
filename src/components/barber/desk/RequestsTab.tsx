import { uiLocale } from '@/lib/i18n';
import PlayBanner from '@/components/PlayBanner';
import Icon from '@/components/Icon';
import { styleName } from '@/lib/catalog';
import type { DeskInfo } from '@/components/barber/ReceiptDesk';
import type { Go } from '@/components/barber/Dashboard';
import { roleAllows, type ShopAccess } from '@/lib/shop-roles';
import { useT } from '@/lib/prefs-context';
import { bookingWhatsApp } from '@/lib/phone';
import BookingChat, { ARRIVAL, RecentBookingChats } from '@/components/BookingChat';
import { askConfirm, askText } from '@/components/Dialogs';
import HomeSummary from '@/components/barber/HomeSummary';
import { dayTime, svcName, type Accepted, type MyShop, type Req, type State } from './types';
import type { Act } from './useDesk';
import { ArrivalServices, RequestCard } from './requests';
import type { Tab } from './nav';
import BookingRules from '@/components/BookingRules';

type Finish = (a: Accepted, billNow: boolean) => Promise<void> | void;

/** One confirmed booking on the «الطلبات» tab: who, when, what, chat, and the close-out buttons. */
function AcceptedCard({ a, act, info, access, unread, simple, pos, finish, onChat }: {
  a: Accepted; act: Act; info: DeskInfo | null; access: ShopAccess | null; unread: number; simple: boolean; pos: boolean;
  finish: Finish; onChat: () => unknown;
}) {
  const t = useT();
  const whatsapp = bookingWhatsApp(a.phone);
  const canQueue = roleAllows(access, 'queue');
  return (
    <div className="card grid gap-2 acc-card">
      <div className="between"><b>{a.no != null && a.status !== 'booked' ? `#${a.no} · ` : ''}{t(a.name)}</b><span className="num">{a.services.length ? `${a.price} ${t('جنيه')}` : t('السعر يتحدد في المحل')}</span></div>
      {a.booking_no != null && <span className="small">{t('رقم الحجز')} <strong className="num">{a.booking_no.toLocaleString(uiLocale())}</strong></span>}
      {a.scheduled_at && <span className="appt"><Icon name="clock" size={16} />{t('ميعاد:')} {dayTime(a.scheduled_at)}</span>}
      <span className="small">{svcName(a.services, t)}{a.style && <> · <b className="style-tag">{styleName(a.style)}</b></>}{a.note && <span className="muted"> · «{t(a.note)}»</span>}</span>
      {a.group_id && a.status !== 'booked' && !a.services.length && info && canQueue &&
        <ArrivalServices ticketId={a.id} services={info.services} act={act} />}
      {a.free_visit && <span className="pill warn"><Icon name="gift" size={14} />{t('هدية الولاء')}</span>}
      {a.arrival && a.arrival !== 'none' && <span className={`pill${a.arrival === 'late' ? ' warn' : ' ok'}`}>{t(ARRIVAL[a.arrival] ?? a.arrival)}{a.arrival === 'late' && a.late_min ? ` · ${t('{v0} دقيقة', { v0: a.late_min })}` : ''}</span>}
      {a.group_id && a.can_chat !== false && <BookingChat group={a.group_id} unread={unread} onChange={onChat} />}
      {canQueue && a.group_id && simple && a.status === 'queued' && <button className="btn ghost" onClick={() => act('shop_call_simple', { p_ticket: a.id })}>
        <Icon name="bell" size={20} />{t('نادي الزبون')}
      </button>}
      <div className="icon-actions">
        {a.phone && <a className="ia call" href={`tel:${a.phone}`}><Icon name="phone" size={24} /><span>{t('اتصل')}</span></a>}
        {whatsapp && <a className="ia call" href={whatsapp} target="_blank" rel="noreferrer"><Icon name="chat" size={24} /><span>{t('واتساب')}</span></a>}
        {canQueue && ['booked', 'queued', 'called'].includes(a.status) && (
          <button className="ia no" onClick={async () => {
            const reason = await askText(t('اكتب سبب الإلغاء.'), { ok: t('الغي'), required: true });
            if (reason?.trim()) await act('shop_queue_cancel', { p_ticket: a.id, p_reason: reason.trim() }, t('الحجز اتلغى واتبلغ الزبون.'));
          }}><Icon name="x" size={24} /><span>{t('الغي')}</span></button>
        )}
        {(canQueue || roleAllows(access, 'pos')) && a.status !== 'booked' && (
          <>
            {pos ? <>
              <button type="button" className="ia ok" onClick={() => void finish(a, true)}><Icon name="receipt" size={24} /><span>{t('خلص واعمل الفاتورة')}</span></button>
              <button type="button" className="ia ok" onClick={() => void finish(a, false)}><Icon name="clock" size={24} /><span>{t('خلص والفاتورة بعدين')}</span></button>
            </> : <button type="button" className="ia ok" onClick={() => void finish(a, false)}><Icon name="check" size={24} /><span>{t('تم تقديم الخدمة')}</span></button>}
            <button className="ia no" onClick={async () => { if (await askConfirm(t('تسجّل إن {name} مجاش؟ بيتحسب عليه لو عدّت 10 دقايق على ميعاده أو من ما ناديته.', { name: a.name }), { danger: true, ok: t('مجاش') })) await act('shop_close_ticket', { p_ticket: a.id, p_outcome: 'no_show' }, t('اتسجل إنه مجاش.')); }}><Icon name="alert" size={24} /><span>{t('مجاش')}</span></button>
          </>
        )}
      </div>
    </div>
  );
}

/** The desk's «الطلبات» tab: today's summary, new requests, and the confirmed bookings. */
export function RequestsTab({ shop, simple, has, show, canAutoAccept, reqs, accepted, st, act, info, access, chatBadges, onGo, finish, reload, acted }: {
  shop: MyShop; simple: boolean; has: (f: string) => boolean; show: (k: Go) => boolean; canAutoAccept: boolean;
  reqs: Req[]; accepted: Accepted[]; st: State | null; act: Act; info: DeskInfo | null; access: ShopAccess | null;
  chatBadges: Record<string, number>; onGo: (k: Tab) => void; finish: Finish; reload: () => unknown; acted: number;
}) {
  const t = useT();
  return (
    <>
      <PlayBanner />
      {simple && has('money') && roleAllows(access, 'pos') && <button className="btn ghost" type="button" onClick={() => onGo('stats')}><Icon name="users" size={20} />{t('ضيف زبون من المحل')}</button>}
      {canAutoAccept && (
        <p className="small muted row"><Icon name={shop.auto_accept ? 'check' : 'bell'} size={16} />
          <span>{shop.auto_accept ? t('القبول التلقائي شغال.') : t('كل حجز لازم تأكده الأول. تقدر تغيّر ده من «المحل».')}</span></p>
      )}
      <HomeSummary shopId={shop.id} requests={reqs.length} queue={st ? st.queue.length : null} chairs={st?.chairs.length ?? 0}
        free={st?.chairs.filter((c) => c.status === 'free').length ?? 0} confirmed={accepted.length}
        showMoney={has('money') && show('report')} show={show} onGo={onGo} acted={acted} />
      <h2 className="desk-h"><Icon name="bell" size={22} />{t('طلبات جديدة')} ({reqs.length.toLocaleString(uiLocale())})</h2>
      {reqs.length ? reqs.map((r) => <RequestCard key={r.request_id} r={r} act={act} big={simple} shopId={shop.id} preview={!roleAllows(access, 'queue')} />)
        : <div className="empty-ico"><Icon name="bell" size={40} /><span>{t('مستني طلبات... أول ما زبون يطلب هيرن هنا.')}</span></div>}
      <BookingRules side="barber" />

      {accepted.length > 0 && <h2 className="desk-h"><Icon name="users" size={22} />{t('الحجوزات المؤكدة')} ({accepted.length.toLocaleString(uiLocale())})</h2>}
      <div className="desk-confirmed">
        {accepted.map((a) => (
          <AcceptedCard key={a.id} a={a} act={act} info={info} access={access} unread={a.group_id ? chatBadges[a.group_id] ?? 0 : 0}
            simple={simple} pos={!simple && show('pos')} finish={finish} onChat={reload} />
        ))}
      </div>
      <RecentBookingChats shop={shop.id} />
    </>
  );
}
