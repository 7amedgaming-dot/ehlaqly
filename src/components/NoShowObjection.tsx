'use client';
// Booking Rules V4 2.3: a customer marked as a no-show can object once, with a fixed reason; the احلقلي team decides.
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, callOr } from '@/lib/sb';
import { useT } from '@/lib/prefs-context';

type State = 'can' | 'early' | 'late' | 'open' | 'accepted' | 'rejected' | null;
export const OBJECTION_REASON: Record<string, string> = {
  came: 'أنا جيت المحل', closed: 'المحل كان مقفول أو مش فاضي', changed: 'كنت لغيت أو غيّرت الميعاد مع المحل', technical: 'التطبيق كان فيه مشكلة',
};
const SAID: Record<string, string> = {
  open: 'اعتراضك وصل وبنراجعه. لحد ما نرد، الغياب ده مش محسوب عليك.', accepted: 'اعتراضك اتقبل، والغياب مش محسوب عليك.',
  early: 'المحل سجّل الغياب قبل وقته، فمش محسوب عليك.', rejected: 'راجعنا اعتراضك، والغياب لسه محسوب.', late: 'الاعتراض متاح لحد 14 يوم من الحجز.',
};

export default function NoShowObjection({ booking }: { booking: string }) {
  const t = useT();
  const [state, setState] = useState<State>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const read = useCallback(() => callOr<State>('my_no_show_objection', { p_booking: booking }, async () => null).catch(() => null), [booking]);
  useEffect(() => { let live = true; void read().then((s) => { if (live) setState(s); }); return () => { live = false; }; }, [read]);
  if (!state) return null;
  const good = state === 'accepted' || state === 'early';
  if (state !== 'can') return <p className={`note${good ? ' ok' : ''}`} role="status"><Icon name={good ? 'check' : 'clock'} size={18} /><span>{t(SAID[state])}</span></p>;
  if (!open) return <button type="button" className="btn ghost" onClick={() => setOpen(true)}><Icon name="alert" size={18} />{t('الغياب ده مش صح؟ اعترض')}</button>;
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setErr('');
    try { await call('no_show_object', { p_booking: booking, p_reason: reason }); setState('open'); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <form className="card grid gap-2" aria-label={t('اعتراض على الغياب')} onSubmit={send}>
      <label className="field">{t('إيه اللي حصل؟')}
        <select className="input" required value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">{t('اختار')}</option>
          {Object.entries(OBJECTION_REASON).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
        </select></label>
      <span className="small muted">{t('فريق احلقلي هيراجع سجل الحجز ويرد عليك. الاعتراض مرة واحدة لكل حجز.')}</span>
      {err && <p className="err" role="alert">{t(err)}</p>}
      <div className="actions two">
        <button className="btn" disabled={busy}>{busy ? t('لحظة...') : t('ابعت الاعتراض')}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => setOpen(false)}>{t('رجوع')}</button></div>
    </form>
  );
}
