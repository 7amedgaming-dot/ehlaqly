'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useApp } from '@/lib/store';
import DocPage from '@/components/DocPage';

/** Account deletion page (Google Play asks for a web link where people can delete their account). */
export default function DeleteAccountPage() {
  const { s, reset } = useApp();
  const [ask, setAsk] = useState(false);
  const [done, setDone] = useState(false);
  const erase = () => {
    reset();
    try { sessionStorage.clear(); localStorage.removeItem('ehlaqly:shop'); } catch { /* ignore */ }
    setDone(true);
  };
  return (
    <DocPage title="مسح الحساب">
      <p>لو عايز تمسح حسابك في احلقلي، هنمسح:</p>
      <ul>
        <li>اسمك ورقم موبايلك.</li>
        <li>حجوزاتك اللي فاتت ونقطك ورصيد المحفظة.</li>
        <li>اسمك من على تقييماتك (التقييم نفسه بيفضل من غير اسم، عشان تقييم المحل ما يتغيرش).</li>
        <li>لو إنت حلاق: بيانات محلك وصوره وحساب الصنايعية.</li>
      </ul>
      <p>المسح بيتم خلال 30 يوم ومينفعش يرجع. الفواتير اللي القانون بيطلب نحتفظ بيها بتفضل من غير ما تتربط باسمك.</p>

      {done ? (
        <p className="note ok"><span>اتمسح حسابك وكل بياناتك من الجهاز ده.</span></p>
      ) : !s.me.loggedIn ? (
        <p className="note"><span>سجّل دخول الأول من <Link href="/login?next=/delete-account" className="underline">هنا</Link> عشان نعرف أنهي حساب نمسحه.</span></p>
      ) : ask ? (
        <div className="note busy" style={{ display: 'grid', gap: 10 }}>
          <span>متأكد إنك عايز تمسح حساب <b>{s.me.name}</b> (<span dir="ltr" className="num">{s.me.phone}</span>)؟ مينفعش ترجع فيه.</span>
          <div className="actions two">
            <button className="btn danger" onClick={erase}>أيوه، امسح حسابي</button>
            <button className="btn ghost" onClick={() => setAsk(false)}>لا، رجوع</button>
          </div>
        </div>
      ) : (
        <button className="btn danger" style={{ maxWidth: 320 }} onClick={() => setAsk(true)}>امسح حسابي</button>
      )}
      <p className="muted small">في النسخة التجريبية دي، البيانات محفوظة على جهازك بس، والمسح بيمسحها من الجهاز على طول.</p>
    </DocPage>
  );
}
