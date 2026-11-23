'use client';
import Link from 'next/link';
import { useApp } from '@/lib/store';
import { SUPPORT, hasSupport } from '@/lib/support';
import DocPage from '@/components/DocPage';

/**
 * Account deletion page (Google Play asks for a web link where people can delete their account).
 * Deletion is done by the احلقلي team on request: the page sends the request with the account's name and phone.
 * (It used to clear only the old demo data on this device and then say the account was deleted.)
 */
export default function DeleteAccountPage() {
  const { s } = useApp();
  const me = s.me;
  const text = `عايز أمسح حسابي في احلقلي.${me.loggedIn ? `\nالاسم: ${me.name}\nالرقم: ${me.phone}` : ''}`;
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

      {!me.loggedIn ? (
        <p className="note"><span>سجّل دخول الأول من <Link href="/login?next=/delete-account" className="underline">هنا</Link> عشان نعرف أنهي حساب نمسحه، أو ابعتلنا الطلب من رقمك.</span></p>
      ) : (
        <p className="note busy"><span>طلب مسح حساب <b>{me.name}</b> (<span dir="ltr" className="num">{me.phone}</span>). ابعت الطلب من نفس الرقم عشان نتأكد إنه حسابك.</span></p>
      )}
      {hasSupport ? (
        <div className="row flex-wrap">
          {SUPPORT.whatsapp && <a className="btn danger" style={{ width: 'auto' }} href={`https://wa.me/${SUPPORT.whatsapp}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">ابعت طلب المسح على واتساب</a>}
          {SUPPORT.email && <a className="btn ghost" style={{ width: 'auto' }} href={`mailto:${SUPPORT.email}?subject=${encodeURIComponent('مسح حساب احلقلي')}&body=${encodeURIComponent(text)}`}>ابعت الطلب بالإيميل</a>}
        </div>
      ) : (
        <p className="note warn"><span>وسيلة التواصل مع الدعم هتتضاف قريب.</span></p>
      )}
    </DocPage>
  );
}
