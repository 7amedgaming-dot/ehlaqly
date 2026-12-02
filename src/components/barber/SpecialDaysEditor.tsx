'use client';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import { softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { hourWords } from './HoursEditor';

export type SpecialDay = { day: string; closed: boolean; opens: string | null; closes: string | null; label: string };

const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
export const dayWords = (iso: string, lang: string = 'ar') =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-GB' : 'ar-EG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * «أجازات وأيام خاصة» (R9.14): a holiday (closed all day) or other hours for one day or a range,
 * on top of the weekly hours and breaks. The database stops bookings on those days.
 */
export default function SpecialDaysEditor({ shopId }: { shopId: string }) {
  const t = useT();
  const [list, setList] = useState<SpecialDay[] | null>(null);
  const [from, setFrom] = useState(cairoToday());
  const [to, setTo] = useState('');
  const [closed, setClosed] = useState(true);
  const [opens, setOpens] = useState('14:00');
  const [closes, setCloses] = useState('22:00');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = () => call<SpecialDay[]>('shop_special_days_get', { p_shop: shopId }).then(setList).catch(softFail(setList, []));
  useEffect(() => { void load(); }, [shopId]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return null;

  const run = async (fn: string, args: Record<string, unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await call(fn, { p_shop: shopId, ...args }); await load(); setMsg({ ok: true, t: ok }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  const add = () => run('shop_special_days_set', {
    p_from: from, p_to: to || from, p_closed: closed, p_opens: closed ? null : opens, p_closes: closed ? null : closes, p_label: label,
  }, t('اتحفظ ✓')).then(() => { setLabel(''); setTo(''); });

  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="calendar" size={22} />{t('أجازات وأيام خاصة')}</h2>
      <span className="muted small">{t('يوم أجازة أو مواعيد مختلفة ليوم معيّن (عيد، سفر، مناسبة). الحجز بيمشي عليها لوحده.')}</span>
      <div className="row flex-wrap gap-2">
        <label className="field"><span className="small">{t('من يوم')}</span>
          <input className="input" type="date" min={cairoToday()} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field"><span className="small">{t('لحد يوم (اختياري)')}</span>
          <input className="input" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="seg-tabs sm" role="tablist">
        <button type="button" role="tab" aria-selected={closed} className={closed ? 'on' : ''} onClick={() => setClosed(true)}>{t('مقفول طول اليوم')}</button>
        <button type="button" role="tab" aria-selected={!closed} className={!closed ? 'on' : ''} onClick={() => setClosed(false)}>{t('مواعيد تانية')}</button>
      </div>
      {!closed && (
        <div className="row flex-wrap gap-2">
          <label className="field"><span className="small">{t('بيفتح')}</span><input className="input" type="time" value={opens} onChange={(e) => setOpens(e.target.value)} /></label>
          <label className="field"><span className="small">{t('بيقفل')}</span><input className="input" type="time" value={closes} onChange={(e) => setCloses(e.target.value)} /></label>
        </div>
      )}
      <input className="input" maxLength={40} placeholder={t('السبب (اختياري): العيد، سفر…')} aria-label={t('السبب (اختياري): العيد، سفر…')} value={label} onChange={(e) => setLabel(e.target.value)} />
      <button type="button" className="btn sm" disabled={busy || !from} onClick={() => void add()}>{t('ضيف')}</button>
      {list.length === 0 ? <span className="small muted">{t('مفيش أيام خاصة جاية.')}</span> : list.map((d) => (
        <div key={d.day} className="between small">
          <span><b>{dayWords(d.day)}</b> · {d.closed ? t('أجازة') : `${hourWords(d.opens ?? '')} – ${hourWords(d.closes ?? '')}`}{d.label ? ` · ${d.label}` : ''}</span>
          <button type="button" className="link-btn small" disabled={busy} aria-label={t('امسح {v0}', { v0: dayWords(d.day) })}
            onClick={() => void run('shop_special_days_clear', { p_from: d.day, p_to: d.day }, t('اتمسح ✓'))}>{t('امسح')}</button>
        </div>
      ))}
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
    </section>
  );
}
