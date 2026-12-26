import { uiLocale } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { call } from '@/lib/sb';
import Icon from '@/components/Icon';
import { styleName } from '@/lib/catalog';
import { type DeskInfo } from '@/components/barber/ReceiptDesk';
import { useT } from '@/lib/prefs-context';
import { askConfirm } from '@/components/Dialogs';
import { type Act } from './useDesk';
import { type Req, dayTime, svcName, time, REASONS } from './types';

export function ArrivalServices({ ticketId, services, act }: { ticketId: string; services: DeskInfo['services']; act: Act }) {
  const t = useT();
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const available = services.filter((service) => service.offered && service.price > 0 && service.duration_min > 0);
  if (!available.length) return null;

  const save = async () => {
    setSaving(true);
    try {
      await act('shop_choose_arrival_services', { p_ticket: ticketId, p_services: selected }, t('تم حفظ الخدمات'));
    } finally {
      setSaving(false);
    }
  };
  return <details>
    <summary>{t('حدد الخدمات عند الوصول')}</summary>
    <div className="grid gap-2">
      {available.map((service) => (
        <label className="row" key={service.key}>
          <input type="checkbox" checked={selected.includes(service.key)} disabled={saving} onChange={(event) => {
            const checked = event.target.checked;
            setSelected((current) => checked ? [...current, service.key] : current.filter((key) => key !== service.key));
          }} />
          {t(service.name)} · {service.price.toLocaleString(uiLocale())} {t('جنيه')}
        </label>
      ))}
      <button type="button" className="btn sm" disabled={saving || !selected.length} onClick={() => void save()}>{t('حفظ الخدمات')}</button>
    </div>
  </details>;
}

/** Who is this customer: new, a regular, or someone who booked before and didn't come. */
function History({ r }: { r: Req }) {
  const t = useT();
  if (r.no_shows > 0) return <span className="pill warn"><Icon name="alert" size={14} />{t('مجاش')} {r.no_shows.toLocaleString(uiLocale())} {t('مرة قبل كده')}</span>;
  if (r.visits > 0) return <span className="pill ok"><Icon name="heart" size={14} />{t('جالك')} {r.visits.toLocaleString(uiLocale())} {t('مرة')}</span>;
  return <span className="pill app">{t('زبون جديد')}</span>;
}

export function RequestCard({ r, act, big, shopId, preview = false }: { r: Req; act: Act; big?: boolean; shopId: string; preview?: boolean }) {
  const t = useT();
  const [rejecting, setRejecting] = useState(false);
  const [proposing, setProposing] = useState(false);
  return (
    <div className={`card grid gap-2 req-card${big ? ' big' : ''}`}>
      <div className="between"><b style={{ fontSize: big ? 20 : 17 }}>{t(r.name)}{r.people > 1 ? t(' · {people} أفراد', { people: r.people }) : ''}</b><span className="num" style={{ fontSize: big ? 20 : 16 }}>{r.price.toLocaleString(uiLocale())} {t('جنيه')}</span></div>
      {r.booking_no != null && <span className="small">{t('رقم الحجز')} <strong className="num">{r.booking_no.toLocaleString(uiLocale())}</strong></span>}
      <div className="row flex-wrap"><History r={r} />
        {r.scheduled_at ? <span className="appt"><Icon name="clock" size={16} />{t('ميعاد:')} {dayTime(r.scheduled_at)}</span> : <span className="appt now"><Icon name="walk" size={16} />{t('جاي دلوقتي')}</span>}
        <span className="pill"><Icon name="users" size={14} />{t('عدد الأشخاص: {v0}', { v0: r.people.toLocaleString(uiLocale()) })}</span></div>
      {r.free_visit && <span className="pill warn"><Icon name="gift" size={14} />{t('هدية الولاء في الزيارة دي')}</span>}
      {r.members.map((m, i) => (
        <span key={i} className="small">{r.people > 1 ? t('الفرد {v0}: ', { v0: i + 1 }) : ''}{svcName(m.services, t)}
          {m.style && <> · <b className="style-tag">{styleName(m.style)}</b></>}{m.note && <span className="muted"> · «{t(m.note)}»</span>}</span>
      ))}
      {r.proposed_at
        ? <span className="note warn small"><Icon name="clock" size={16} />{t('اقترحت')} {dayTime(r.proposed_at)}{t(': مستنيين رد الزبون (لحد 30 دقيقة).')}</span>
        : <span className="muted small">{t('الطلب من')} {time(r.requested_at)} {t('· لو ما ردتش خلال 10 دقايق بيتلغي')}</span>}
      <span className="muted small">{t('الرسايل مع الزبون بتتفتح أول ما تقبل الحجز.')}</span>
      {preview ? null : proposing ? (
        <ProposeTime shopId={shopId} minutes={Math.max(30, Math.round(r.duration_min / Math.max(1, r.people)))} onCancel={() => setProposing(false)}
          onPick={async (at) => { if (await act('shop_propose_time', { p_request: r.request_id, p_at: at }, t('اتبعت الميعاد للزبون.'))) setProposing(false); }} />
      ) : rejecting ? (
        <div className="grid gap-2">
          <div className="chips">{REASONS.map((x) => <button key={x} className="chip" onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: false, p_reason: x }, t('اترفض الطلب.'))}>{x}</button>)}</div>
          <button className="btn sm ghost" onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: false, p_reason: '' }, t('اترفض الطلب.'))}>{t('ارفض من غير سبب')}</button>
          <button className="btn sm ghost danger" onClick={async () => {
            if (await askConfirm(t('ترفض {name} وتمنعه يحجز عندك تاني على احلقلي؟ تقدر ترجّعه من «سجل الطلبات».', { name: r.name }), { ok: t('ارفض وامنعه') }))
              await act('shop_block_request', { p_request: r.request_id }, t('اترفض، ومش هيقدر يحجز عندك تاني.'));
          }}><Icon name="lock" size={16} />{t('ارفض وامنعه يحجز عندك')}</button>
          <button className="btn sm ghost" onClick={() => { setRejecting(false); setProposing(true); }}><Icon name="clock" size={16} />{t('اقترح ميعاد تاني بدل الرفض')}</button>
          <button className="btn sm ghost" onClick={() => setRejecting(false)}>{t('رجوع')}</button>
        </div>
      ) : (
        <div className="actions two">
          <button className={`btn big-ok${big ? ' xl' : ''}`} onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: true }, t('اتقبل الطلب'))}><Icon name="check" size={24} />{t('اقبل')}</button>
          <button className={`btn big-no${big ? ' xl' : ''}`} onClick={() => setRejecting(true)}><Icon name="x" size={24} />{t('ارفض')}</button>
          {!r.proposed_at && <button className="btn ghost req-propose" onClick={() => setProposing(true)}><Icon name="clock" size={20} />{t('اقترح موعد آخر')}</button>}
        </div>
      )}
    </div>
  );
}

/** «اقترح ميعاد تاني»: the shop's free slots for the next 7 days; the customer has to agree (master plan R10.9). */
function ProposeTime({ shopId, minutes, onPick, onCancel }: { shopId: string; minutes: number; onPick: (at: string) => void; onCancel: () => void }) {
  const t = useT();
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 86400000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }));
  const [day, setDay] = useState(days[0]);
  const [slots, setSlots] = useState<{ at: string }[] | null>(null);
  useEffect(() => {
    setSlots(null);
    void call<{ at: string; free: number }[]>('shop_slots', { p_shop: shopId, p_day: day, p_minutes: minutes }).then((x) => setSlots(x.filter((s) => s.free > 0))).catch(() => setSlots([]));
  }, [shopId, day, minutes]);
  return (
    <div className="grid gap-2">
      <b className="small">{t('اختار ميعاد تبعته للزبون')}</b>
      <div className="chips">{days.map((d) => (
        <button key={d} className={`chip${d === day ? ' on' : ''}`} onClick={() => setDay(d)}>
          {new Date(d + 'T12:00:00').toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric' })}</button>))}</div>
      {slots === null ? <span className="muted small">{t('لحظة...')}</span> : !slots.length ? <span className="muted small">{t('مفيش مواعيد فاضية اليوم ده.')}</span> : (
        <div className="chips">{slots.map((s) => <button key={s.at} className="chip" onClick={() => onPick(s.at)}>{time(s.at)}</button>)}</div>
      )}
      <button className="btn sm ghost" onClick={onCancel}>{t('رجوع')}</button>
    </div>
  );
}
