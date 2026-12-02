'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { call, sb, sbAvailable } from '@/lib/sb';
import DocPage from '@/components/DocPage';

/**
 * Account deletion (Google Play asks for a web link where people can delete their account).
 * - A customer deletes it here, right away (/api/account/delete).
 * - A barber or shop owner sees what deletion would do, types «امسح حسابي», and gets 30 days to change their mind
 *   (R8.12). After that the server deletes the account like the admin would. An admin account can't be deleted here.
 */
type Review = {
  role: string; request: { requested_at: string; delete_after: string } | null;
  shops: { id: string; name: string; branch: boolean; state: string; live: number; team: number }[];
  works_at: string[]; pending_payment: boolean; own_bookings: number;
};
const dayText = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });

export default function DeleteAccountPage() {
  const t = useT();
  const { me, signOut } = useSession();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const customer = me.loggedIn && me.role === 'customer';
  const barber = me.loggedIn && me.role === 'barber';
  const [review, setReview] = useState<Review | null>(null);
  const [words, setWords] = useState('');
  const [reason, setReason] = useState('');
  const loadReview = useCallback(() => call<Review>('account_deletion_status').then(setReview).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => { if (barber) void loadReview(); }, [barber, loadReview]);

  const requestDeletion = async () => {
    setBusy(true); setErr(null);
    try {
      await call('account_deletion_start', { p_confirm: words, p_reason: reason });
      setAsk(false); setWords(''); await loadReview();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  const cancelRequest = async () => {
    setBusy(true); setErr(null);
    try { await call('account_deletion_cancel'); await loadReview(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const erase = async () => {
    setErr(null); setBusy(true);
    try {
      const { data } = await sb().auth.getSession();
      if (!data.session) throw new Error('سجّل دخول تاني الأول.');
      const r = await fetch('/api/account/delete', { method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}` } });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error || 'مقدرناش نمسح الحساب. جرّب تاني.');
      await sb().auth.signOut({ scope: 'local' }).catch(() => {});
      signOut();
      setDone(true);
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <DocPage title={t('مسح الحساب')}>
      <p>{t('لو مسحت حسابك:')}</p>
      <ul>
        <li>{t('اسمك ورقم موبايلك وإيميل الاسترجاع بيتمسحوا، وكمان المحلات المفضلة والإشعارات.')}</li>
        <li>{t('حجوزاتك الشغالة بتتلغي، والمحل بيتبلغ.')}</li>
        <li>{t('تقييماتك بتفضل باسم «زبون»، عشان تقييم المحل ما يتغيرش. ودفاتر المحلات (الحجوزات اللي خلصت والفواتير) بتفضل من غير اسمك ولا رقمك.')}</li>
        <li>{t('الحساب مينفعش يرجع. تقدر تعمل حساب جديد بنفس الرقم بعد كده.')}</li>
      </ul>

      {done ? (
        <p className="note ok"><span>{t('اتمسح حسابك. شكرًا إنك جربت احلقلي.')}</span></p>
      ) : !me.loggedIn ? (
        <p className="note"><span>{t('سجّل دخول الأول من')} <Link href="/login?next=/delete-account" className="underline">{t('هنا')}</Link> {t('عشان نعرف أنهي حساب نمسحه.')}</span></p>
      ) : customer ? (
        ask ? (
          <div className="note busy" style={{ display: 'grid', gap: 10 }}>
            <span>{t('متأكد إنك عايز تمسح حساب')} <b>{t(me.name)}</b> (<span dir="ltr" className="num">{me.phone}</span>{t(')؟ مينفعش ترجع فيه.')}</span>
            {err && <span className="err">{err}</span>}
            <div className="actions two">
              <button className="btn danger" disabled={busy || !sbAvailable} onClick={erase}>{busy ? t('بنمسح...') : t('أيوه، امسح حسابي')}</button>
              <button className="btn ghost" disabled={busy} onClick={() => { setAsk(false); setErr(null); }}>{t('لا، رجوع')}</button>
            </div>
          </div>
        ) : (
          <button className="btn danger" style={{ maxWidth: 320 }} onClick={() => setAsk(true)}>{t('امسح حسابي')}</button>
        )
      ) : barber ? (
        <div className="grid gap-3">
          <p>{t('بعد مسح حسابك، محلاتك هتتقفل وحجوزاتها الشغالة هتتلغي وأصحابها هيتبلغوا. فواتير ودفاتر المحلات بتفضل محفوظة من غير اسمك.')}</p>
          {!review ? null : review.request ? (
            <div className="note warn grid gap-2" role="status">
              <span>{t('حسابك هيتمسح يوم {date}. لحد اليوم ده كل حاجة شغالة عادي، وتقدر تلغي الطلب.', { date: dayText(review.request.delete_after) })}</span>
              <button className="btn" disabled={busy} onClick={() => void cancelRequest()}>{busy ? t('لحظة...') : t('الغي طلب المسح')}</button>
            </div>
          ) : (
            <>
              <div className="card grid gap-1.5">
                <b>{t('اللي هيحصل:')}</b>
                {review.shops.length ? review.shops.map((s) => (
                  <span key={s.id} className="small">{s.branch ? t('فرع {name}', { name: s.name }) : s.name}
                    {t(': هيتقفل · {live} حجز شغال هيتلغي · {team} عامل هيتفصل', { live: String(s.live), team: String(s.team) })}</span>
                )) : <span className="small">{t('معندكش محلات.')}</span>}
                {review.works_at.length > 0 && <span className="small">{t('هتتفصل عن: {shops}', { shops: review.works_at.join('، ') })}</span>}
                {review.own_bookings > 0 && <span className="small">{t('حجوزاتك كزبون ({n}) هتتلغي.', { n: String(review.own_bookings) })}</span>}
                {review.pending_payment && <span className="small">{t('عندك دفعة اشتراك بتتراجع. لو اتأكدت قبل المسح، الفلوس مش بترجع لوحدها: كلّم الدعم.')}</span>}
                <span className="small muted">{t('بعد ما تطلب، معاك ٣٠ يوم تلغي فيهم الطلب. بعدها الحساب بيتمسح ومينفعش يرجع.')}</span>
              </div>
              {ask ? (
                <div className="grid gap-2">
                  <label className="field"><span className="small muted">{t('اكتب «امسح حسابي» عشان تأكد')}</span>
                    <input className="input" value={words} onChange={(e) => setWords(e.target.value)} /></label>
                  <label className="field"><span className="small muted">{t('السبب (اختياري)')}</span>
                    <input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></label>
                  <div className="actions two">
                    <button className="btn danger" disabled={busy || words.trim() !== 'امسح حسابي'} onClick={() => void requestDeletion()}>{busy ? t('بنبعت الطلب...') : t('أكّد طلب مسح الحساب')}</button>
                    <button className="btn ghost" disabled={busy} onClick={() => setAsk(false)}>{t('رجوع')}</button>
                  </div>
                </div>
              ) : <button className="btn danger" style={{ maxWidth: 320 }} onClick={() => setAsk(true)}>{t('اطلب مسح حسابك')}</button>}
            </>
          )}
          {err && <p className="err" role="alert">{err}</p>}
        </div>
      ) : <p className="note">{t('حساب الإدارة بيتدار من لوحة الإدارة.')}</p>}
    </DocPage>
  );
}
