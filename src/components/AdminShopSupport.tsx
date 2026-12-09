'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/components/PrefsProvider';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Snapshot = {
  id: string; expires_at: string; reason: string; open: boolean; visible: boolean; state: string;
  chairs: number; requests: number; queued: number; appointments: number;
};
type Past = { id: string; by: string; reason: string; minutes: number; started_at: string; ended_at: string | null; ended_by: string | null; views: number };
const ENDED: Record<string, string> = { staff: 'الموظف قفلها', owner: 'صاحب المحل قفلها', timeout: 'خلصت مدتها' };
const SUB_STATE: Record<string, string> = { trial: 'شهر مجاني', active: 'دافع', grace: 'مهلة', ended: 'منتهي', none: 'من غير اشتراك' };

export default function AdminShopSupport({ shopId }: { shopId: string }) {
  const t = useT();
  const [snapshot, setSnapshot] = useState<Snapshot | null | undefined>();
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState(15);
  const [history, setHistory] = useState<Past[] | null>(null);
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
      <p className="small muted">{t('جلسة للاطلاع بس، من غير كلمة سر صاحب المحل ومن غير أرقام الفلوس. صاحب المحل بيوصله إشعار وبيشوف تنبيه طول الجلسة ويقدر ينهيها. كل فتح وعرض وقفل بيتسجل في سجل المراجعة.')}</p>
      {error && <p className="err" role="alert">{t(error)}</p>}
      {snapshot === undefined && !error && <p className="small muted" role="status">{t('بنحمّل...')}</p>}
      {snapshot === undefined && error && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void run()}>{t('جرّب تاني')}</button>}
      {snapshot === null && <form className="grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (busy || reason.trim().length < 3) return;
        void run(async () => {
          await call('admin_shop_support_start', { p_shop: shopId, p_reason: reason, p_minutes: minutes });
          setReason('');
        });
      }}>
        <label className="field"><span>{t('سبب فتح الجلسة')}</span>
          <input className="input" maxLength={180} value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        <label className="field"><span>{t('مدة الجلسة')}</span>
          <select className="input" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
            {[5, 15, 30, 60].map((m) => <option key={m} value={m}>{t('{n} دقيقة', { n: m })}</option>)}
          </select></label>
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
      {history === null
        ? <button type="button" className="link-btn small" onClick={() => void call<Past[]>('admin_shop_support_history', { p_shop: shopId }).then(setHistory).catch((e: Error) => setError(e.message))}>{t('الجلسات اللي فاتت')}</button>
        : !history.length ? <span className="small muted">{t('مفيش جلسات قبل كده.')}</span>
        : <ul className="grid gap-1 small">{history.map((h) => <li key={h.id}>
            {new Date(h.started_at).toLocaleString(uiLocale(), { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })} · {h.by} · {h.reason} · {t('{n} دقيقة', { n: h.minutes })}
            {h.ended_by ? ` · ${t(ENDED[h.ended_by] ?? h.ended_by)}` : ` · ${t('شغّالة')}`} · {t('{n} عرض', { n: h.views })}</li>)}</ul>}
    </section>
  );
}
