'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';

import { useCallback, useEffect, useState } from 'react';
import { call, sb } from '@/lib/sb';

type Report = { id: number; kind: 'booking' | 'home' | 'review' | 'reply'; body: string | null; created_at: string; image?: boolean };
const LABEL = { booking: 'رسالة حجز', home: 'رسالة زيارة منزلية', review: 'تقييم', reply: 'رد محل' };

export default function AdminSafety() {
  const t = useT();
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [photos, setPhotos] = useState<Record<number, string>>({});
  // a reported photo: a 5-minute link, and the database logs who looked
  const showPhoto = async (id: number) => {
    const token = (await sb().auth.getSession()).data.session?.access_token;
    const res = await fetch('/api/booking-chat/image-url', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ report: id }) }).then((r) => r.json()).catch(() => null) as { url?: string | null; error?: string } | null;
    if (res?.url) setPhotos((p) => ({ ...p, [id]: res.url! })); else setError(res?.error ?? t('مقدرناش نجيب الصورة.'));
  };
  const load = useCallback(async () => {
    try { setReports(await call<Report[]>('admin_safety_reports')); setError(null); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const resolve = async (id: number, hide: boolean) => {
    setBusy(id);
    try { await call('admin_safety_resolve', { p_report: id, p_hide: hide }); await load(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  };

  return <section className="card grid gap-3">
    <h2 className="h3">{t('بلاغات المحتوى')}</h2>
    {error && <p className="err" role="alert">{error}</p>}
    {reports?.length === 0 && <p className="muted small">{t('مفيش بلاغات مفتوحة.')}</p>}
    {reports?.map((report) => <article className="admin-shop" key={report.id}>
      <div className="between"><b>{t(LABEL[report.kind])}</b><time dateTime={report.created_at}>{new Date(report.created_at).toLocaleDateString(uiLocale())}</time></div>
      <p dir="auto" style={{ overflowWrap: 'anywhere' }}>{report.body || t('المحتوى غير متاح.')}</p>
      {report.image && (photos[report.id]
        ? <img className="chat-img" src={photos[report.id]} alt={t('الصورة المبلّغ عنها')} />
        : <button type="button" className="btn sm ghost" onClick={() => void showPhoto(report.id)}>{t('اعرض الصورة')}</button>)}
      <div className="chips">
        <button type="button" className="btn sm danger" disabled={busy !== null} onClick={() => void resolve(report.id, true)}>{t('اخفي المحتوى')}</button>
        <button type="button" className="btn sm ghost" disabled={busy !== null} onClick={() => void resolve(report.id, false)}>{t('اقفل البلاغ')}</button>
      </div>
    </article>)}
  </section>;
}
