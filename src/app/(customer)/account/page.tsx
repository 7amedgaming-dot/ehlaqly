'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import Icon from '@/components/Icon';
import MyLoyalty from '@/components/LoyaltyCard';
import { MyFavorites } from '@/components/Favorites';
import LinkWays from '@/components/LinkWays';
import LinkedAccounts from '@/components/LinkedAccounts';
import NotifyPrompt from '@/components/NotifyPrompt';
import SupportLinks from '@/components/SupportLinks';
import FollowUs from '@/components/FollowUs';
import CustomerGuide from '@/components/CustomerGuide';
import { call, hasSession, myProfile, sb, sbAvailable } from '@/lib/sb';
import VerifyPhone from '@/components/VerifyPhone';
import { useT } from '@/components/PrefsProvider';

type Profile = { full_name: string; phone: string | null; role: string; phone_verified?: boolean };

/** «حسابي» on the real account: who I am, my visits, loyalty cards, notifications, support and links. */
export default function AccountPage() {
  const t = useT();
  const session = useSession();
  const router = useRouter();
  const [signed, setSigned] = useState<boolean | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [visits, setVisits] = useState<{ done: number; upcoming: number } | null>(null);

  useEffect(() => {
    if (!sbAvailable) { setSigned(false); return; }
    void hasSession().then(async (yes) => {
      setSigned(yes);
      if (!yes) return;
      const p = await myProfile();
      setMe(p);
      if (p) setVerified(!!p.phone_verified);
      const list = await call<{ tab: string }[]>('my_bookings').catch(() => []);
      setVisits({ done: list.filter((b) => b.tab === 'completed').length, upcoming: list.filter((b) => b.tab === 'upcoming' || b.tab === 'in_progress').length });
    });
  }, []);

  const signOut = async () => {
    await sb().auth.signOut().catch(() => {});
    session.signOut();
    router.push('/');
  };

  if (signed === null) return <div className="c-pad"><div className="empty" aria-busy="true">{t('بنفتح...')}</div></div>;
  if (!signed) {
    return (
      <div className="c-pad">
        <h1 className="title">{t('حسابي')}</h1>
        <div className="empty-ico"><Icon name="user" size={40} /><span>{t('ادخل بحسابك عشان تحجز وتتابع حجوزاتك.')}</span>
          <Link className="btn sm" href="/login?as=customer&next=/account">{t('دخول')}</Link></div>
        <nav className="row flex-wrap small muted" aria-label={t('روابط')}>
          <Link href="/about" className="underline">{t('عن احلقلي')}</Link><span>·</span>
          <Link href="/terms" className="underline">{t('الشروط')}</Link><span>·</span><Link href="/privacy" className="underline">{t('سياسة الخصوصية')}</Link>
        </nav>
      </div>
    );
  }

  return (
    <div className="c-pad">
      <div className="between">
        <h1 className="title">{t('حسابي')}</h1>
        <button className="btn sm ghost" onClick={signOut}><Icon name="logout" size={16} />{t('خروج')}</button>
      </div>

      <section className="card between">
        <div className="row"><span className="who-ico sm"><Icon name="user" size={26} /></span>
          <div><b>{me?.full_name || '—'}</b><div className="muted num" dir="ltr" style={{ textAlign: 'end' }}>{me?.phone ?? ''}</div></div></div>
        {verified != null && <VerifyPhone phone={me?.phone ?? null} verified={verified} onDone={() => setVerified(true)} />}
      </section>

      <div className="kpi-row">
        <Link href="/bookings" className="kpi"><Icon name="check" size={22} /><b className="num">{(visits?.done ?? 0).toLocaleString('ar-EG')}</b><span>{t('زيارة خلصت')}</span></Link>
        <Link href="/bookings" className="kpi"><Icon name="clock" size={22} /><b className="num">{(visits?.upcoming ?? 0).toLocaleString('ar-EG')}</b><span>{t('حجز جاي')}</span></Link>
      </div>

      <LinkedAccounts />
      <LinkWays />
      <CustomerGuide />
      <MyFavorites />
      <MyLoyalty />
      <NotifyPrompt text={t('شغّل الإشعارات عشان يوصلك تأكيد الحجز وتذكير الميعاد ودورك لما يقرّب.')} />

      <section className="card grid gap-2">
        <Link href="/about" className="between"><span className="row"><Icon name="info" size={20} />{t('عن احلقلي')}</span><Icon name="chevron" size={18} /></Link>
        <Link href="/settings" className="between"><span className="row"><Icon name="gear" size={20} />{t('الإعدادات')}</span><Icon name="chevron" size={18} /></Link>
        <Link href="/visit" className="between"><span className="row"><Icon name="home" size={20} />{t('طلبات الحلاقة في البيت')}</span><Icon name="chevron" size={18} /></Link>
        <Link href="/bookings" className="between"><span className="row"><Icon name="ticket" size={20} />{t('حجوزاتي')}</span><Icon name="chevron" size={18} /></Link>
      </section>

      <section className="card grid gap-2">
        <b className="row"><Icon name="chat" size={20} />{t('محتاج مساعدة؟')}</b>
        <SupportLinks />
      </section>

      <FollowUs />

      <nav className="row flex-wrap small muted" aria-label={t('روابط')}>
        <Link href="/terms" className="underline">{t('الشروط')}</Link><span>·</span>
        <Link href="/privacy" className="underline">{t('سياسة الخصوصية')}</Link><span>·</span>
        <Link href="/delete-account" className="underline">{t('مسح الحساب')}</Link>
      </nav>
    </div>
  );
}
