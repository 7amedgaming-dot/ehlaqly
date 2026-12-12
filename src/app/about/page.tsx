'use client';

import Link from 'next/link';
import { useT } from '@/lib/prefs-context';
import SupportLinks from '@/components/SupportLinks';
import CustomerShell from '@/components/CustomerShell';
import HomeLogo from '@/components/HomeLogo';
import Icon from '@/components/Icon';
import { useOptionalSession } from '@/lib/session';

const TOPICS = [
  ["احجز دور دلوقتي", "اختار محل من اكتشف واضغط احجز دلوقتي. اكتب اسمك ورقم موبايلك. هتعرف حالة الطلب من حجوزاتي لحد ما دورك ييجي."],
  ["احجز بميعاد", "اختار يوم وساعة من المواعيد الفاضية. بعد التأكيد هتلاقي الميعاد في تذكرتك، ورقم الدور بيظهر قبل الميعاد بربع ساعة."],
  ["٩ زيارات والعاشرة ببلاش", "في المحلات اللي مشغّلة الولاء، كل زيارة بتخلص عن طريق احلقلي بتديك ختم. أول خدمة في الزيارة العاشرة ببلاش."],
  ["الإشعارات", "لو شغّلت الإشعارات، هيوصلك تأكيد الحجز وتنبيه قبل الميعاد أو لما دورك يقرّب. تقدر تتحكم فيها من الإعدادات."],
  ["إلغاء الحجز", "افتح الحجز من حجوزاتي واضغط إلغي لو زر الإلغاء ظاهر. لو دورك بدأ، تواصل مع المحل."],
  ["خصوصيتك", "رقمك مطلوب للحجز. فريق المحل يقدر يشوفه بعد قبول الحجز عشان يكلمك. تقدر تبدأ مسح حسابك من حسابي."],
  ["عندك محل؟", "افتح محلك باسم المحل واسمك ورقم للتواصل ومكان المحل. تقدر تكمّل الخدمات والأسعار والصور بعدين."]
] as const;

export default function AboutPage() {
  const t = useT();
  const me = useOptionalSession()?.me;
  const content = <article className="c-pad grid gap-3">
    <h1 className="title">{t('عن احلقلي')}</h1>
    <p>{t('احلقلي بيساعدك تلاقي حلاق قريب وتحجز دورك أو ميعاد، وتتابع الحجز من موبايلك.')}</p>
    {TOPICS.map(([title, description]) => <section className="card grid gap-1" key={title}>
      <h2 className="h3">{t(title)}</h2><p className="small" style={{ margin: 0 }}>{t(description)}</p>
      {title === 'عندك محل؟' && <Link href="/barbers" className="underline small">{t('انضم كحلاق')}</Link>}
      {title === 'خصوصيتك' && <Link href="/privacy" className="underline small">{t('سياسة الخصوصية')}</Link>}
    </section>)}
    <section className="card grid gap-2"><Link className="set-row account-row" href="/about/developers"><span lang="en" dir="ltr">Developers &amp; Contributors</span><Icon name="chevron" size={18} /></Link></section>
    <section className="card grid gap-2"><h2 className="h3">{t('محتاج مساعدة؟')}</h2><SupportLinks /></section>
  </article>;

  if (me?.role !== 'barber') return <CustomerShell>{content}</CustomerShell>;
  return (
    <div className="dash">
      <header className="dash-top"><div className="dash-inner dash-head">
        <HomeLogo sub={t('حساب المحل')} />
        <Link className="btn sm ghost" href="/barber"><Icon name="arrowBack" size={18} />{t('رجوع')}</Link>
      </div></header>
      <main id="main" tabIndex={-1} className="dash-inner dash-body">{content}</main>
    </div>
  );
}
