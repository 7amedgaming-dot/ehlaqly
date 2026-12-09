'use client';
import { useEffect, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { Button, useDraft } from '@/components/ui';
import { call } from '@/lib/sb';
import { errorCode } from '@/lib/errors';
import { latinDigits } from '@/lib/format';
import { useDeskInfo } from './ReceiptDesk';
import { cairoDay, n } from './pos-lib';
import { bookingAttempt, clearBookingAttempt, type BookingAttempt } from '@/lib/booking-attempt';

/** Half-hour times of a day the shop can book, 9 AM to 11:30 PM (the same grid as shop_slots). */
const TIMES = Array.from({ length: 30 }, (_, i) => `${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** «2026-12-05» + «15:30» in Cairo → an ISO time with Cairo's offset (Egypt is UTC+2, no summer time). */
export const cairoIso = (day: string, time: string) => `${day}T${time}:00+02:00`;

/**
 * «حجز جديد» from the desk (master plan R7.4): a customer called or stopped by. Now = joins the queue (not here
 * yet); later = a half-hour slot, joins the queue 15 minutes before. Never counts on the plan (R10.16).
 * The draft (name, phone, services) stays on this device until it is booked.
 */
export default function DeskBooking({ shopId, onDone, onClose, start }: { shopId: string; onDone: (msg: string) => void; onClose: () => void; start?: 'now' | 'later' }) {
  const t = useT();
  const { info } = useDeskInfo(shopId);
  const [name, setName, clearName] = useDraft(`desk-book-name:${shopId}`, '');
  const [phone, setPhone, clearPhone] = useDraft(`desk-book-phone:${shopId}`, '');
  const [svcs, setSvcs, clearSvcs] = useDraft<string[]>(`desk-book-svcs:${shopId}`, []);
  const [when, setWhen, clearWhen] = useDraft<'now' | 'later'>(`desk-book-when:${shopId}`, 'now');
  // «إضافة زبون» opens on «دلوقتي», «حجز جديد» on a time (Ehlaqly 2.0 quick actions)
  useEffect(() => { if (start) setWhen(start); }, [start]); // eslint-disable-line react-hooks/exhaustive-deps
  const [day, setDay, clearDay] = useDraft(`desk-book-day:${shopId}`, cairoDay());
  const [time, setTime, clearTime] = useDraft(`desk-book-time:${shopId}`, '15:00');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const attempt = useRef<BookingAttempt | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const offered = info?.services.filter((s) => s.offered) ?? [];
  const toggle = (k: string) => setSvcs((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]));
  // decision 7: «دلوقتي» adds a person to the queue with no data at all: «زبون» and the usual haircut
  const quick = when === 'now' && !svcs.length;
  const pick = svcs.length ? svcs : [(offered.find((s) => s.key === 'hair') ?? offered[0])?.key].filter(Boolean) as string[];
  const total = offered.filter((s) => pick.includes(s.key)).reduce((a, s) => a + s.price, 0);

  const save = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true); setErr(null);
    try {
      const args = {
        p_shop: shopId, p_name: name.trim() || (when === 'now' ? 'زبون' : ''), p_phone: latinDigits(phone).replace(/[^0-9+]/g, ''), p_services: when === 'now' ? pick : svcs,
        p_at: when === 'later' ? cairoIso(day, time) : null,
      };
      const storageKey = `ehlaqly:desk-book-attempt:${shopId}`;
      attempt.current = await bookingAttempt(storageKey, attempt.current, args);
      const r = await call<{ no: number | null; status: string }>('shop_desk_book_retryable', { ...args, p_request_id: attempt.current.key });
      clearName(); clearPhone(); clearSvcs();
      clearWhen(); clearDay(); clearTime();
      attempt.current = null;
      clearBookingAttempt(storageKey);
      onDone(r.status === 'booked' ? t('الميعاد اتحجز. هيدخل الدور قبل ميعاده بربع ساعة.') : t('اتضاف للدور برقم {no}.', { no: n(r.no ?? 0) }));
    } catch (e) {
      setErr(errorCode(e) === 'slot_full' ? t('الميعاد ده اتملى. اختار ميعاد تاني.') : (e as Error).message);
    } finally { submitting.current = false; setBusy(false); }
  };

  return (
    <section className="card grid gap-3" aria-labelledby="desk-book-title">
      <div className="between">
        <h2 className="desk-h" id="desk-book-title"><Icon name="plus" size={20} />{t('حجز جديد')}</h2>
        <button type="button" className="icon-btn" aria-label={t('اقفل')} onClick={onClose}><Icon name="x" size={18} /></button>
      </div>
      <label className="field">{t('اسم الزبون')}<input className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
      <label className="field">{t('رقم الموبايل (اختياري)')}<input className="input num" dir="ltr" type="tel" inputMode="tel" maxLength={16} value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small muted">{t('الخدمات')}</legend>
        <div className="chips">{offered.map((s) => (
          <button key={s.key} type="button" className={`chip${svcs.includes(s.key) ? ' on' : ''}`} aria-pressed={svcs.includes(s.key)} onClick={() => toggle(s.key)}>
            {t(s.name)} · {n(s.price)}
          </button>))}</div>
      </fieldset>
      <div className="range-seg" role="tablist" aria-label={t('امتى؟')}>
        <button type="button" role="tab" aria-selected={when === 'now'} className={when === 'now' ? 'on' : ''} onClick={() => setWhen('now')}>{t('دلوقتي')}</button>
        <button type="button" role="tab" aria-selected={when === 'later'} className={when === 'later' ? 'on' : ''} onClick={() => setWhen('later')}>{t('ميعاد')}</button>
      </div>
      {when === 'later' && (
        <div className="two-inputs">
          <label className="field">{t('اليوم')}<input className="input" type="date" value={day} min={cairoDay()} onChange={(e) => setDay(e.target.value)} /></label>
          <label className="field">{t('الساعة')}
            <select className="input" value={time} onChange={(e) => setTime(e.target.value)}>{TIMES.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
        </div>
      )}
      <p className="muted small" style={{ margin: 0 }}>{t('الحجز اللي بتسجله إنت مش بيتحسب على باقتك.')}</p>
      {err && <p className="err" role="alert">{err}</p>}
      {when === 'now' && <p className="muted small" style={{ margin: 0 }}>{t('الاسم والخدمة اختياري: من غيرهم بيدخل «زبون» على قص الشعر.')}</p>}
      <Button busy={busy} disabled={when === 'now' ? !pick.length : !name.trim() || !svcs.length} onClick={() => void save()}>
        {quick && !name.trim() ? t('ضيفه للدور') : t('احجز')}{total > 0 ? ` · ${n(total)} ${t('جنيه')}` : ''}
      </Button>
    </section>
  );
}
