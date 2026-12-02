'use client';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { translate } from '@/lib/i18n';
import type { Lang } from '@/lib/prefs';

export type DayHours = { dow: number; opens: string; closes: string; closed: boolean };
// Saturday first, the way people in Egypt read the week
export const WEEK = [6, 0, 1, 2, 3, 4, 5];
export const DAY_NAME = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const ar = (s: string) => s.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

/** «٣ العصر», «١٢ الضهر», «١١:٣٠ بالليل» (the same words the database writes for customers). */
const isEn = () => typeof document !== 'undefined' && document.documentElement.lang === 'en';
const dayName = (dow: number) => (isEn() ? translate('en', DAY_NAME[dow]) : DAY_NAME[dow]);
export const hourWords = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  const hh = h === 0 ? 12 : h > 12 ? h - 12 : h;
  if (isEn()) return `${hh}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
  const part = h < 5 ? 'بالليل' : h < 12 ? 'الصبح' : h < 16 ? 'الضهر' : h < 19 ? 'العصر' : 'بالليل';
  return ar(`${hh}${m ? `:${String(m).padStart(2, '0')}` : ''} ${part}`);
};
export const hoursText = (d: DayHours) => (d.closed ? (isEn() ? 'Closed' : 'مقفول') : `${hourWords(d.opens)} – ${hourWords(d.closes)}`);

/** The week in one line, like the customer page shows it (shop_hours_text in SQL). */
export function weekText(week: DayHours[]): string {
  const parts: string[] = [];
  let first = -1, last = -1, prev = '';
  const flush = () => parts.push(`${first === last ? dayName(first) : `${dayName(first)} ${isEn() ? 'to' : 'لـ'} ${dayName(last)}`}: ${prev}`);
  for (const dow of WEEK) {
    const d = week.find((x) => x.dow === dow);
    if (!d) return '';
    const cur = hoursText(d);
    if (first < 0) first = dow;
    else if (cur !== prev) { flush(); first = dow; }
    prev = cur; last = dow;
  }
  if (!parts.length) return isEn() ? `Every day ${prev}` : `كل يوم ${prev}`;
  flush();
  return parts.join(' · ');
}

/** Compress a common schedule and keep the grouped week for a more varied one. */
export function hoursSummary(week: DayHours[], lang: Lang = 'ar'): string {
  const ordered = WEEK.map((dow) => week.find((day) => day.dow === dow));
  if (ordered.some((d) => !d)) return '';
  const days = ordered as DayHours[];
  const t = (ar: string, vars?: Record<string, string>) => translate(lang, ar, vars);
  const hour = (time: string) => {
    if (lang === 'ar') return hourWords(time);
    const [h, m] = time.split(':').map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
  };
  const dayName = (d: DayHours) => t(DAY_NAME[d.dow]);
  const open = days.filter((d) => !d.closed);
  if (!open.length) return t('المحل مقفول طول الأسبوع');
  const sorted = [...open].sort((a, b) => open.filter((d) => sameHours(d, b)).length - open.filter((d) => sameHours(d, a)).length);
  const usual = sorted[0];
  const different = open.filter((d) => !sameHours(usual, d));
  const closed = days.filter((d) => d.closed);
  const vars = { from: hour(usual.opens), to: hour(usual.closes) };
  if (!closed.length && !different.length) return t('متاح كل يوم من {from} لـ {to}', vars);
  if (!different.length || different.length + closed.length <= 2) {
    const exceptions = days.filter((d) => d.closed || !sameHours(usual, d)).map((d) => {
      if (d.closed) return dayName(d);
      const data = { day: dayName(d), from: hour(d.opens), to: hour(d.closes) };
      return t(d.closes === usual.closes ? '{day} من {from}' : d.opens === usual.opens ? '{day} لحد {to}' : '{day} من {from} لـ {to}', data);
    }).join(t(' و'));
    return t('متاح كل الأيام من {from} لـ {to} ما عدا {exceptions}', { ...vars, exceptions });
  }
  if (lang === 'ar') return weekText(week);
  const groups: { first: DayHours; last: DayHours }[] = [];
  for (const day of days) {
    const group = groups.at(-1);
    if (group && (group.last.closed && day.closed || !group.last.closed && !day.closed && sameHours(group.last, day))) group.last = day;
    else groups.push({ first: day, last: day });
  }
  return groups.map(({first, last}) => `${first === last ? dayName(first) : `${dayName(first)}–${dayName(last)}`} ${first.closed
    ? t('مقفول') : `${hour(first.opens)}–${hour(first.closes)}`}`).join(' · ');
}

function sameHours(a: DayHours, b: DayHours) {
  return a.opens === b.opens && a.closes === b.closes;
}

/** A day-named problem with the hours, or null. */
export function hoursError(week: DayHours[]): string | null {
  for (const dow of WEEK) {
    const d = week.find((x) => x.dow === dow);
    if (!d || d.closed) continue;
    if (!d.opens || !d.closes) return `اكتب ساعة الفتح والقفل يوم ${DAY_NAME[dow]}.`;
    if (d.opens === d.closes) return `يوم ${DAY_NAME[dow]}: ساعة الفتح زي ساعة القفل.`;
  }
  return null;
}

export const defaultWeek = (): DayHours[] => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dow: d, opens: '12:00', closes: '00:00', closed: false }));
export const loadWeek = (shopId: string) => call<DayHours[]>('shop_hours_get', { p_shop: shopId }).then((h) => (h.length === 7 ? h : defaultWeek()));

/**
 * Opening hours per weekday (closing after midnight is fine). Booking times follow them, and the
 * customer page shows them in words. Controlled (value + onChange): the shop screen saves them with
 * everything else. Without `value` (a barber who isn't the owner) it loads them and shows them.
 */
export default function HoursEditor({ shopId, owner, value, onChange }: {
  shopId: string; owner: boolean; value?: DayHours[] | null; onChange?: (w: DayHours[]) => void;
}) {
  const t = useT();
  const [own, setOwn] = useState<DayHours[] | null>(null);
  useEffect(() => { if (value === undefined) void loadWeek(shopId).then(setOwn); }, [shopId, value]);
  const week = value ?? own;
  if (!week) return null;
  const edit = (w: DayHours[]) => (onChange ? onChange(w) : setOwn(w));
  const set = (dow: number, p: Partial<DayHours>) => edit(week.map((d) => (d.dow === dow ? { ...d, ...p } : d)));
  const sat = week.find((x) => x.dow === 6)!;
  const allLike = () => edit(week.map((d) => ({ ...d, opens: sat.opens, closes: sat.closes, closed: sat.closed })));
  const fridayPrayer = () => edit(week.map((d) => (d.dow === 5 ? { ...d, closed: false, opens: '14:00', closes: d.closes || sat.closes } : d)));
  const can = owner && !!onChange;
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="clock" size={22} />{t('مواعيد المحل')}</h2>
      <span className="muted small">{t('الزباين بيحجزوا مواعيد جوه الساعات دي بس. لو بتقفل بعد نص الليل، اكتب ساعة القفل عادي (مثلًا ٢ بالليل).')}</span>
      {can && (
        <div className="row flex-wrap">
          <button type="button" className="chip" onClick={allLike}>{t('كل الأيام زي السبت')}</button>
          <button type="button" className="chip" onClick={fridayPrayer}>{t('الجمعة بعد الصلاة')}</button>
        </div>
      )}
      {WEEK.map((dow) => {
        const d = week.find((x) => x.dow === dow)!;
        return (
          <div key={dow} className={`hours-row${d.closed ? ' closed' : ''}`}>
            <b>{t(DAY_NAME[dow])}</b>
            <label className="row small"><input type="checkbox" checked={!d.closed} disabled={!can} onChange={(e) => set(dow, { closed: !e.target.checked })}
              aria-label={t('{v0} فاتح', { v0: DAY_NAME[dow] })} />{d.closed ? t('مقفول') : t('فاتح')}</label>
            <input className="input num" type="time" dir="ltr" value={d.opens} disabled={!can || d.closed} onChange={(e) => set(dow, { opens: e.target.value })} aria-label={t('فتح {v0}', { v0: DAY_NAME[dow] })} />
            <input className="input num" type="time" dir="ltr" value={d.closes} disabled={!can || d.closed} onChange={(e) => set(dow, { closes: e.target.value })} aria-label={t('قفل {v0}', { v0: DAY_NAME[dow] })} />
          </div>
        );
      })}
      <span className="small"><span className="muted">{t('الزباين هيشوفوا:')} </span>{weekText(week)}</span>
    </section>
  );
}
