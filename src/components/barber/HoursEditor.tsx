'use client';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';

export type DayHours = { dow: number; opens: string; closes: string; closed: boolean };
// Saturday first, the way people in Egypt read the week
export const WEEK = [6, 0, 1, 2, 3, 4, 5];
export const DAY_NAME = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const fmt = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  const hour = (h % 12 || 12).toLocaleString('ar-EG');
  const minutes = m ? ':' + m.toLocaleString('ar-EG', { minimumIntegerDigits: 2 }) : '';
  const period = h < 5 ? 'بالليل' : h < 12 ? 'الصبح' : h < 16 ? 'الضهر' : h < 19 ? 'العصر' : 'بالليل';
  return hour + minutes + ' ' + period;
};
export const hoursText = (d: DayHours) => (d.closed ? 'مقفول' : fmt(d.opens) + ' – ' + fmt(d.closes));

/** Draft opening hours for the shop's single save action. */
export default function HoursEditor({ week, onChange, disabled }: { week: DayHours[]; onChange: (days: DayHours[]) => void; disabled: boolean }) {
  const translate = useT();
  const t = useT();
  const set = (dow: number, patch: Partial<DayHours>) => onChange(week.map((d) => d.dow === dow ? { ...d, ...patch } : d));
  const copyAll = () => {
    const sat = week.find((d) => d.dow === 6)!;
    onChange(week.map((d) => ({ ...sat, dow: d.dow })));
  };
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="clock" size={22} />{translate('مواعيد المحل')}</h2>
      <span className="muted small">الزباين بيحجزوا مواعيد جوه الساعات دي بس. لو بتقفل بعد نص الليل، اكتب ساعة القفل عادي (مثلًا ٠٢:٠٠).</span>
      {WEEK.map((dow) => {
        const d = week.find((x) => x.dow === dow)!;
        return (
          <div key={dow} className="hours-row">
            <b>{t(DAY_NAME[dow])}</b>
            <label className="row small"><input type="checkbox" checked={!d.closed} aria-label={t('المحل فاتح يوم {day}', { day: t(DAY_NAME[dow]) })} disabled={disabled} onChange={(e) => set(dow, { closed: !e.target.checked })} />{t(d.closed ? 'مقفول' : 'فاتح')}</label>
              <input className="input num" type="time" dir="ltr" value={d.opens} disabled={disabled || d.closed} onChange={(e) => set(dow, { opens: e.target.value })} aria-label={t('فتح {day}', { day: t(DAY_NAME[dow]) })} />
              <input className="input num" type="time" dir="ltr" value={d.closes} disabled={disabled || d.closed} onChange={(e) => set(dow, { closes: e.target.value })} aria-label={t('قفل {day}', { day: t(DAY_NAME[dow]) })} />
          </div>
        );
      })}
      <div className="row flex-wrap">
        <button type="button" className="btn sm ghost" disabled={disabled} onClick={copyAll}>{t('كل الأيام زي السبت')}</button>
        <button type="button" className="btn sm ghost" disabled={disabled} onClick={() => set(5, { opens: '13:00', closed: false })}>{t('الجمعة بعد الصلاة')}</button>
      </div>
    </section>
  );
}
