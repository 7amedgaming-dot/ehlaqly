'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';

export type DayHours = { dow: number; opens: string; closes: string; closed: boolean };
// Saturday first, the way people in Egypt read the week
export const WEEK = [6, 0, 1, 2, 3, 4, 5];
export const DAY_NAME = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const fmt = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  const ampm = h < 12 ? 'ص' : 'م';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}${m ? `:${String(m).padStart(2, '0')}` : ''} ${ampm}`;
};
export const hoursText = (d: DayHours) => (d.closed ? 'مقفول' : `${fmt(d.opens)} – ${fmt(d.closes)}`);

/** Owner: opening hours per weekday (closing after midnight is fine). Booking times follow them. */
export default function HoursEditor({ shopId, owner }: { shopId: string; owner: boolean }) {
  const [week, setWeek] = useState<DayHours[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    void call<DayHours[]>('shop_hours_get', { p_shop: shopId }).then((h) =>
      setWeek(h.length === 7 ? h : [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dow: d, opens: '12:00', closes: '00:00', closed: false }))));
  }, [shopId]);
  if (!week) return null;
  const set = (dow: number, p: Partial<DayHours>) => setWeek((w) => w!.map((d) => (d.dow === dow ? { ...d, ...p } : d)));
  const copyAll = (from: DayHours) => setWeek((w) => w!.map((d) => ({ ...d, opens: from.opens, closes: from.closes, closed: from.closed })));
  const save = async () => {
    setMsg(null);
    // check here first, so the message names the day
    for (const dow of WEEK) {
      const d = week.find((x) => x.dow === dow)!;
      if (d.closed) continue;
      if (!d.opens || !d.closes) return setMsg({ ok: false, t: `اكتب ساعة الفتح والقفل يوم ${DAY_NAME[dow]}.` });
      if (d.opens === d.closes) return setMsg({ ok: false, t: `يوم ${DAY_NAME[dow]}: ساعة الفتح زي ساعة القفل.` });
    }
    try { await call('shop_hours_set', { p_shop: shopId, p_hours: week }); setMsg({ ok: true, t: 'اتحفظت المواعيد. مواعيد الحجز هتمشي عليها.' }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="clock" size={22} />مواعيد المحل</h2>
      <span className="muted small">الزباين بيحجزوا مواعيد جوه الساعات دي بس. لو بتقفل بعد نص الليل، اكتب ساعة القفل عادي (مثلًا ٢ بالليل).</span>
      {WEEK.map((dow) => {
        const d = week.find((x) => x.dow === dow)!;
        return (
          <div key={dow} className={`hours-row${d.closed ? ' closed' : ''}`}>
            <b>{DAY_NAME[dow]}</b>
            <label className="row small"><input type="checkbox" checked={!d.closed} disabled={!owner} onChange={(e) => set(dow, { closed: !e.target.checked })}
              aria-label={`${DAY_NAME[dow]} فاتح`} />{d.closed ? 'مقفول' : 'فاتح'}</label>
            <input className="input num" type="time" dir="ltr" value={d.opens} disabled={!owner || d.closed} onChange={(e) => set(dow, { opens: e.target.value })} aria-label={`فتح ${DAY_NAME[dow]}`} />
            <input className="input num" type="time" dir="ltr" value={d.closes} disabled={!owner || d.closed} onChange={(e) => set(dow, { closes: e.target.value })} aria-label={`قفل ${DAY_NAME[dow]}`} />
          </div>
        );
      })}
      {owner && <>
        <button type="button" className="link-btn small" onClick={() => copyAll(week.find((x) => x.dow === 6)!)}>خلّي كل الأيام زي السبت</button>
        {msg && <p className={msg.ok ? 'note ok' : 'err'}><span>{msg.t}</span></p>}
        <button className="btn" onClick={save}><Icon name="check" size={18} />احفظ المواعيد</button>
      </>}
    </section>
  );
}
