'use client';
// Admin 4.0 (4.6أ): this month's goals next to what happened (admin_goals). A goal stays every month until it is changed.
import { useCallback, useEffect, useState } from 'react';
import { ReportWait } from '@/components/AdminHomeReport';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';

export const GOAL_LABELS: Record<string, string> = { shops_new: 'محلات جديدة', shops_paid: 'محلات دفعت اشتراك', customers_new: 'زباين جدد', bookings: 'طلبات حجز من التطبيق',
  revenue: 'إيراد محصّل (جنيه)', profit: 'نتيجة التشغيل (جنيه)', expenses: 'مصروفات (جنيه)، ما تزيدش عن' };
// money that is booked on one day of the month: a straight line to the end of the month would mislead
const NO_ESTIMATE = ['profit', 'expenses'];
type Item = { key: string; actual: number; target: number | null };
type Data = { month: string; first: string; left: number; passed: number; can_edit: boolean; items: Item[] };
const n = (x: number) => x.toLocaleString(uiLocale(), { maximumFractionDigits: 0 });
const before = (month: string) => { const d = new Date(`${month}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); };

export default function AdminGoals() {
  const t = useT();
  const [d, setD] = useState<Data | null | undefined>();
  const [month, setMonth] = useState<string | null>(null);   // null = this month
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => call<Data>('admin_goals', { p_month: month }).then((r) => setD(Array.isArray(r?.items) ? r : null)).catch(() => setD(null)), [month]);
  useEffect(() => { void load(); }, [load]);
  if (!d) return <ReportWait failed={d === null} />;
  const now = month === null;
  const go = (to: string | null) => { setD(undefined); setForm(null); setMsg(null); setMonth(to); };
  const save = async () => {
    if (!form) return;
    const changed = d.items.filter((x) => form[x.key].trim() !== String(x.target ?? ''));
    setBusy(true); setMsg(null);
    try {
      if (changed.length) await call('admin_goals_save', { p_goals: Object.fromEntries(changed.map((x) => [x.key, form[x.key].trim() === '' ? null : Number(form[x.key])])) });
      await load(); setForm(null); setMsg({ ok: true, t: 'اتحفظ.' });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  const row = ({ key, actual, target }: Item) => {
    const label = t(GOAL_LABELS[key] ?? key), limit = key === 'expenses';
    const pct = target ? Math.round((actual / target) * 100) : null;
    const over = limit && target !== null && actual > target;
    const guess = now && target && d.passed >= 0.2 && !NO_ESTIMATE.includes(key) ? Math.round(actual / d.passed) : null;
    return <div key={key} className="grid gap-1" role="group" aria-label={label}>
      <div className="between wrap small"><b>{label}</b>
        <span className="num">{target === null ? n(actual) : t('{a} من {b}', { a: n(actual), b: n(target) })}{pct !== null && ` · ${n(pct)}%`}</span></div>
      {target !== null && <div aria-hidden style={{ height: 8, borderRadius: 4, overflow: 'hidden', background: 'var(--line)' }}>
        <div data-bar style={{ height: '100%', width: `${Math.min(Math.max(pct ?? 0, 0), 100)}%`, background: over ? 'var(--busy)' : 'var(--accent)' }} /></div>}
      <small className={over ? 'err' : 'muted'}>{target === null ? t('مفيش هدف') : limit ? (over ? t('عدّى الحد بـ{n}', { n: n(actual - target) }) : t('فاضل {n} لحد الهدف', { n: n(target - actual) }))
        : actual >= target ? t('الهدف اتحقق') : t('فاضل {n}', { n: n(target - actual) })}
        {guess !== null && ` · ${t('لو كملنا كده: حوالي {n}', { n: n(guess) })}`}</small>
    </div>;
  };
  return (
    <div className="grid gap-3">
      <div className="between wrap">
        <b>{new Date(`${d.month}T12:00:00Z`).toLocaleDateString(uiLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b>
        <span className="chips">
          {d.month > d.first && <button type="button" className="chip" onClick={() => go(before(d.month))}>{t('الشهر اللي قبله')}</button>}
          {!now && <button type="button" className="chip" onClick={() => go(null)}>{t('الشهر ده')}</button>}
        </span>
      </div>
      <small className="muted">{now ? t('فاضل {n} يوم في الشهر بعد النهارده.', { n: n(d.left) }) : t('شهر خلص، والأهداف هي اللي كانت سارية وقتها.')}</small>
      {!form ? d.items.map(row) : <form className="grid gap-2" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {d.items.map(({ key }) => <label key={key} className="between small"><span>{t(GOAL_LABELS[key] ?? key)}</span>
          <input className="input sm" style={{ width: 120, flexShrink: 0 }} type="number" inputMode="numeric" min={1} value={form[key]} placeholder={t('مفيش هدف')}
            onChange={(e) => { setForm({ ...form, [key]: e.target.value }); setMsg(null); }} /></label>)}
        <small className="muted">{t('الهدف شهري، وبيفضل ساري كل شهر لحد ما تغيّره. سيبه فاضي لو مش عايز هدف.')}</small>
        <div className="chips"><button className="btn sm" disabled={busy}>{t('احفظ')}</button>
          <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { setForm(null); setMsg(null); }}>{t('إلغاء')}</button></div>
      </form>}
      {msg && <p className={msg.ok ? 'note' : 'err'} role={msg.ok ? 'status' : 'alert'}><span>{t(msg.t)}</span></p>}
      {now && !form && d.can_edit && <button type="button" className="btn sm ghost" style={{ width: 'auto', justifySelf: 'start' }}
        onClick={() => { setMsg(null); setForm(Object.fromEntries(d.items.map((x) => [x.key, String(x.target ?? '')]))); }}>{t('عدّل الأهداف')}</button>}
    </div>
  );
}
