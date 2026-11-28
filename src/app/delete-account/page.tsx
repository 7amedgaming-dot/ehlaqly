'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { call, sb, sbAvailable } from '@/lib/sb';
import DocPage from '@/components/DocPage';

/**
 * Account deletion (Google Play asks for a web link where people can delete their account).
 * - A customer deletes it here, right away (/api/account/delete).
 * - A barber, shop owner or admin can't: they request deletion here and management processes it.
 */
export default function DeleteAccountPage() {
  const { me, signOut } = useSession();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const customer = me.loggedIn && me.role === 'customer';
  const barber = me.loggedIn && me.role === 'barber';
  const [requested, setRequested] = useState<string | null>(null);
  const [requestReady, setRequestReady] = useState(false);
  useEffect(() => {
    if (!barber) return;
    let active = true;
    void call<string | null>('account_deletion_request').then((value) => {
      if (active) setRequested(value);
    }).catch(() => {}).finally(() => { if (active) setRequestReady(true); });
    return () => { active = false; };
  }, [barber]);

  const requestDeletion = async () => {
    setBusy(true); setErr(null);
    try {
      setRequested(await call<string>('account_deletion_request', { p_submit: true }));
      setAsk(false);
    } catch (e) { setErr((e as Error).message); }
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
    <DocPage title="مسح الحساب">
      <p>لو مسحت حسابك:</p>
      <ul>
        <li>اسمك ورقم موبايلك وإيميل الاسترجاع بيتمسحوا، وكمان المحلات المفضلة والإشعارات وعناوين الحلاقة في البيت.</li>
        <li>حجوزاتك الشغالة بتتلغي، والمحل بيتبلغ.</li>
        <li>تقييماتك بتفضل باسم «زبون»، عشان تقييم المحل ما يتغيرش. ودفاتر المحلات (الحجوزات اللي خلصت والفواتير) بتفضل من غير اسمك ولا رقمك.</li>
        <li>الحساب مينفعش يرجع. تقدر تعمل حساب جديد بنفس الرقم بعد كده.</li>
      </ul>

      {done ? (
        <p className="note ok"><span>اتمسح حسابك. شكرًا إنك جربت احلقلي.</span></p>
      ) : !me.loggedIn ? (
        <p className="note"><span>سجّل دخول الأول من <Link href="/login?next=/delete-account" className="underline">هنا</Link> عشان نعرف أنهي حساب نمسحه.</span></p>
      ) : customer ? (
        ask ? (
          <div className="note busy" style={{ display: 'grid', gap: 10 }}>
            <span>متأكد إنك عايز تمسح حساب <b>{me.name}</b> (<span dir="ltr" className="num">{me.phone}</span>)؟ مينفعش ترجع فيه.</span>
            {err && <span className="err">{err}</span>}
            <div className="actions two">
              <button className="btn danger" disabled={busy || !sbAvailable} onClick={erase}>{busy ? 'بنمسح...' : 'أيوه، امسح حسابي'}</button>
              <button className="btn ghost" disabled={busy} onClick={() => { setAsk(false); setErr(null); }}>لا، رجوع</button>
            </div>
          </div>
        ) : (
          <button className="btn danger" style={{ maxWidth: 320 }} onClick={() => setAsk(true)}>امسح حسابي</button>
        )
      ) : barber ? (
        <div className="grid gap-3">
          <p>بعد مسح حسابك، محلاتك هتتقفل وحجوزاتها الشغالة هتتلغي. هنتواصل مع أصحاب الحجوزات، والسجلات المطلوبة للفواتير هتفضل محفوظة.</p>
          {requested ? <p className="note ok" role="status">طلب مسح حسابك وصل يوم {new Date(requested).toLocaleDateString('ar-EG')}. الإدارة هتنفّذه خلال ٣٠ يوم.</p>
            : ask ? <div className="actions two">
              <button className="btn danger" disabled={busy} onClick={() => void requestDeletion()}>{busy ? 'بنبعت الطلب...' : 'أكّد طلب مسح الحساب'}</button>
              <button className="btn ghost" disabled={busy} onClick={() => setAsk(false)}>رجوع</button>
            </div>
            : <button className="btn danger" disabled={!requestReady} onClick={() => setAsk(true)}>اطلب مسح حسابك</button>}
          {err && <p className="err" role="alert">{err}</p>}
        </div>
      ) : <p className="note">حساب الإدارة بيتدار من لوحة الإدارة.</p>}
    </DocPage>
  );
}
