'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';

export type DayHours = { dow: number; opens: string; closes: string; closed: boolean };
// Saturday first, the way people in Egypt read the week
export const WEEK = [6, 0, 1, 2, 3, 4, 5];
export const DAY_NAME = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const ar = (s: string) => s.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

/** «٣ العصر», «١٢ الضهر», «١١:٣٠ بالليل» (the same words the database writes for customers). */
export const hourWords = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  const hh = h === 0 ? 12 : h > 12 ? h - 12 : h;
  const part = h < 5 ? 'بالليل' : h < 12 ? 'الصبح' : h < 16 ? 'الضهر' : h < 19 ? 'العصر' : 'بالليل';
  return ar(`${hh}${m ? `:${String(m).padStart(2, '0')}` : ''} ${part}`);
};
export const hoursText = (d: DayHours) => (d.closed ? 'مقفول' : `${hourWords(d.opens)} – ${hourWords(d.closes)}`);

/** The week in one line, like the customer page shows it (shop_hours_text in SQL). */
export function weekText(week: DayHours[]): string {
  const parts: string[] = [];
  let first = -1, last = -1, prev = '';
  const flush = () => parts.push(`${first === last ? DAY_NAME[first] : `${DAY_NAME[first]} لـ ${DAY_NAME[last]}`}: ${prev}`);
  for (const dow of WEEK) {
    const d = week.find((x) => x.dow === dow);
    if (!d) return '';
    const cur = hoursText(d);
    if (first < 0) first = dow;
    else if (cur !== prev) { flush(); first = dow; }
    prev = cur; last = dow;
  }
  if (!parts.length) return `كل يوم ${prev}`;
  flush();
  return parts.join(' · ');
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
      <h2 className="desk-h"><Icon name="clock" size={22} />مواعيد المحل</h2>
      <span className="muted small">الزباين بيحجزوا مواعيد جوه الساعات دي بس. لو بتقفل بعد نص الليل، اكتب ساعة القفل عادي (مثلًا ٢ بالليل).</span>
      {can && (
        <div className="row flex-wrap">
          <button type="button" className="chip" onClick={allLike}>كل الأيام زي السبت</button>
          <button type="button" className="chip" onClick={fridayPrayer}>الجمعة بعد الصلاة</button>
        </div>
      )}
      {WEEK.map((dow) => {
        const d = week.find((x) => x.dow === dow)!;
        return (
          <div key={dow} className={`hours-row${d.closed ? ' closed' : ''}`}>
            <b>{DAY_NAME[dow]}</b>
            <label className="row small"><input type="checkbox" checked={!d.closed} disabled={!can} onChange={(e) => set(dow, { closed: !e.target.checked })}
              aria-label={`${DAY_NAME[dow]} فاتح`} />{d.closed ? 'مقفول' : 'فاتح'}</label>
            <input className="input num" type="time" dir="ltr" value={d.opens} disabled={!can || d.closed} onChange={(e) => set(dow, { opens: e.target.value })} aria-label={`فتح ${DAY_NAME[dow]}`} />
            <input className="input num" type="time" dir="ltr" value={d.closes} disabled={!can || d.closed} onChange={(e) => set(dow, { closes: e.target.value })} aria-label={`قفل ${DAY_NAME[dow]}`} />
          </div>
        );
      })}
      <span className="small"><span className="muted">الزباين هيشوفوا: </span>{weekText(week)}</span>
    </section>
  );
}
