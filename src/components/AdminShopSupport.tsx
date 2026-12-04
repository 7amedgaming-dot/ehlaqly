'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/components/PrefsProvider';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Snapshot = {
  id: string; expires_at: string; reason: string; open: boolean; visible: boolean; state: string;
  chairs: number; requests: number; queued: number; appointments: number;
};
const SUB_STATE: Record<string, string> = { trial: 'شهر مجاني', active: 'دافع', grace: 'مهلة', ended: 'منتهي', none: 'من غير اشتراك' };

export default function AdminShopSupport({ shopId }: { shopId: string }) {
  const t = useT();
  const [snapshot, setSnapshot] = useState<Snapshot | null | undefined>();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => call<Snapshot | null>('admin_shop_support_view', { p_shop: shopId }), [shopId]);
  useEffect(() => {
    let mounted = true;
    void load().then((value) => { if (mounted) setSnapshot(value); })
      .catch((e: Error) => { if (mounted) setError(e.message); });
    return () => { mounted = false; };
  }, [load]);
  useEffect(() => {
    if (!snapshot) return;
    const expiry = setTimeout(() => setSnapshot(null), Math.max(0, Date.parse(snapshot.expires_at) - Date.now()));
    return () => clearTimeout(expiry);
  }, [snapshot]);
  const run = async (action?: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { if (action) await action(); setSnapshot(await load()); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-2" aria-label={t('جلسة دعم للمحل')}>
      <p className="small muted">{t('جلسة قراءة لمدة ١٥ دقيقة. فتحها وإنهاؤها بيتسجلوا في سجل المراجعة.')}</p>
      {error && <p className="err" role="alert">{t(error)}</p>}
      {snapshot === undefined && !error && <p className="small muted" role="status">{t('بنحمّل...')}</p>}
      {snapshot === undefined && error && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void run()}>{t('جرّب تاني')}</button>}
      {snapshot === null && <form className="grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (busy || reason.trim().length < 3) return;
        void run(async () => {
          await call('admin_shop_support_start', { p_shop: shopId, p_reason: reason });
          setReason('');
        });
      }}>
        <label className="field"><span>{t('سبب فتح الجلسة')}</span>
          <input className="input" maxLength={180} value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        <button type="submit" className="btn sm" disabled={busy || reason.trim().length < 3}>{t('ابدأ جلسة الدعم')}</button>
      </form>}
      {snapshot && <div className="grid gap-2">
        <span className="small">{t('السبب')} · {snapshot.reason}</span>
        <span className="small">{t('تنتهي الساعة')} <time dateTime={snapshot.expires_at}>
          {new Date(snapshot.expires_at).toLocaleTimeString(uiLocale(), { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' })}
        </time></span>
        <div className="chips">
          <span className="chip">{t(snapshot.open ? 'مفتوح' : 'مقفول')}</span>
          <span className="chip">{t(snapshot.visible ? 'ظاهر للزباين' : 'مخفي')}</span>
          <span className="chip">{t(SUB_STATE[snapshot.state] ?? snapshot.state)}</span>
        </div>
        <div className="between small"><span>{t('الكراسي')}</span><b>{snapshot.chairs.toLocaleString(uiLocale())}</b></div>
        <div className="between small"><span>{t('طلبات مستنية')}</span><b>{snapshot.requests.toLocaleString(uiLocale())}</b></div>
        <div className="between small"><span>{t('في الدور')}</span><b>{snapshot.queued.toLocaleString(uiLocale())}</b></div>
        <div className="between small"><span>{t('مواعيد النهارده')}</span><b>{snapshot.appointments.toLocaleString(uiLocale())}</b></div>
        <div className="chips">
          <button className="btn sm ghost" disabled={busy} onClick={() => void run()}>{t('حدّث البيانات')}</button>
          <button className="btn sm ghost" disabled={busy} onClick={() => void run(() => call('admin_shop_support_end', { p_session: snapshot.id }))}>
            {t('انهِ جلسة الدعم')}
          </button>
        </div>
      </div>}
    </section>
  );
}
