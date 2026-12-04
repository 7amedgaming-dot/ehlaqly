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
import FollowUs from '@/components/FollowUs';
import { ExportMyData } from '@/components/MyDevices';
import CustomerGuide from '@/components/CustomerGuide';
import { hasSession, myProfile, sb, sbAvailable } from '@/lib/sb';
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

  useEffect(() => {
    if (!sbAvailable) { setSigned(false); return; }
    void hasSession().then(async (yes) => {
      setSigned(yes);
      if (!yes) return;
      const p = await myProfile();
      setMe(p);
      if (p) setVerified(!!p.phone_verified);
    });
  }, []);

  const signOut = async () => {
    await sb().auth.signOut().catch(() => {});
    session.signOut();
    router.push('/');
  };

  if (signed === null) return <div className="c-pad account-page"><div className="empty" aria-busy="true">{t('بنفتح...')}</div></div>;
  if (!signed) {
    return (
      <div className="c-pad account-page">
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
    <div className="c-pad account-page">
      <div className="between account-heading">
        <h1 className="title">{t('حسابي')}</h1>
        <button className="btn sm ghost" onClick={signOut}><Icon name="logout" size={16} />{t('خروج')}</button>
      </div>

      <section className="card between account-profile">
        <div className="row account-identity"><span className="who-ico sm"><Icon name="user" size={26} /></span>
          <div className="account-identity-text"><b>{me?.full_name || '—'}</b><div className="muted num" dir="ltr" style={{ textAlign: 'end' }}>{me?.phone ?? ''}</div></div></div>
        {verified != null && <div className="account-verification"><VerifyPhone phone={me?.phone ?? null} verified={verified} onDone={() => setVerified(true)} /></div>}
      </section>

      <section className="card account-menu" aria-label={t('حسابي')}>
        <Link href="/settings" className="account-row"><span className="row"><Icon name="gear" size={20} />{t('الإعدادات')}</span><Icon name="chevron" size={18} /></Link>
        <Link href="/account/devices" className="account-row"><span className="row"><Icon name="user" size={20} />{t('الأجهزة المتصلة')}</span><Icon name="chevron" size={18} /></Link>
        <details><summary className="account-row">{t('طرق تسجيل الدخول')}</summary><LinkedAccounts /><LinkWays /></details>
        <details><summary className="account-row">{t('المفضلة')}</summary><MyFavorites /></details>
        <details><summary className="account-row">{t('الولاء')}</summary><MyLoyalty /></details>
        <details><summary className="account-row">{t('الإشعارات')}</summary><NotifyPrompt text={t('شغّل الإشعارات عشان يوصلك تأكيد الحجز وتذكير الميعاد ودورك لما يقرّب.')} /></details>
        <details><summary className="account-row">{t('بيانات حسابك')}</summary><ExportMyData /></details>
        <FollowUs guide={<CustomerGuide />} />
      </section>

      <nav className="row flex-wrap small muted" aria-label={t('روابط')}>
        <Link href="/terms" className="underline">{t('الشروط')}</Link><span>·</span>
        <Link href="/privacy" className="underline">{t('سياسة الخصوصية')}</Link><span>·</span>
        <Link href="/delete-account" className="underline">{t('مسح الحساب')}</Link>
      </nav>
    </div>
  );
}
