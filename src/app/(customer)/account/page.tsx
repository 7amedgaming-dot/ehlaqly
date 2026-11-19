'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { logout } from '@/lib/actions';
import Icon from '@/components/Icon';
import MyLoyalty from '@/components/LoyaltyCard';
import { MyFavorites } from '@/components/Favorites';
import RecoveryEmail from '@/components/RecoveryEmail';
import ChangePassword from '@/components/ChangePassword';
import LinkedAccounts from '@/components/LinkedAccounts';
import NotifyPrompt from '@/components/NotifyPrompt';
import SupportLinks from '@/components/SupportLinks';
import { call, hasSession, myProfile, sb, sbAvailable } from '@/lib/sb';

type Profile = { full_name: string; phone: string | null; role: string; phone_verified?: boolean };

/** «حسابي» on the real account: who I am, my visits, loyalty cards, notifications, support and links. */
export default function AccountPage() {
  const { dispatch } = useApp();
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
    dispatch((st) => { logout(st); return null; });
    router.push('/');
  };

  if (signed === null) return <div className="c-pad"><div className="empty" aria-busy="true">بنفتح...</div></div>;
  if (!signed) {
    return (
      <div className="c-pad">
        <h1 className="title">حسابي</h1>
        <div className="empty-ico"><Icon name="user" size={40} /><span>ادخل بحسابك عشان تحجز وتتابع حجوزاتك.</span>
          <Link className="btn sm" href="/login?as=customer&next=/account">دخول</Link></div>
        <nav className="row flex-wrap small muted" aria-label="روابط">
          <Link href="/terms" className="underline">الشروط</Link><span>·</span><Link href="/privacy" className="underline">سياسة الخصوصية</Link>
        </nav>
      </div>
    );
  }

  return (
    <div className="c-pad">
      <div className="between">
        <h1 className="title">حسابي</h1>
        <button className="btn sm ghost" onClick={signOut}><Icon name="logout" size={16} />خروج</button>
      </div>

      <section className="card between">
        <div className="row"><span className="who-ico sm"><Icon name="user" size={26} /></span>
          <div><b>{me?.full_name || '—'}</b><div className="muted num" dir="ltr" style={{ textAlign: 'end' }}>{me?.phone ?? ''}</div></div></div>
        {verified != null && <span className={`pill ${verified ? 'ok' : 'off'}`}>{verified ? 'الرقم متأكد' : 'الرقم مش متأكد'}</span>}
      </section>

      <div className="kpi-row">
        <Link href="/bookings" className="kpi"><Icon name="check" size={22} /><b className="num">{(visits?.done ?? 0).toLocaleString('ar-EG')}</b><span>زيارة خلصت</span></Link>
        <Link href="/bookings" className="kpi"><Icon name="clock" size={22} /><b className="num">{(visits?.upcoming ?? 0).toLocaleString('ar-EG')}</b><span>حجز جاي</span></Link>
      </div>

      <ChangePassword />
      <LinkedAccounts />
      <RecoveryEmail />
      <MyFavorites />
      <MyLoyalty />
      <NotifyPrompt text="شغّل الإشعارات عشان يوصلك تأكيد الحجز وتذكير الميعاد ودورك لما يقرّب." />

      <section className="card grid gap-2">
        <Link href="/visit" className="between"><span className="row"><Icon name="home" size={20} />طلبات الحلاقة في البيت</span><Icon name="chevron" size={18} /></Link>
        <Link href="/bookings" className="between"><span className="row"><Icon name="ticket" size={20} />حجوزاتي</span><Icon name="chevron" size={18} /></Link>
      </section>

      <section className="card grid gap-2">
        <b className="row"><Icon name="chat" size={20} />محتاج مساعدة؟</b>
        <SupportLinks />
      </section>

      <nav className="row flex-wrap small muted" aria-label="روابط">
        <Link href="/terms" className="underline">الشروط</Link><span>·</span>
        <Link href="/privacy" className="underline">سياسة الخصوصية</Link><span>·</span>
        <Link href="/delete-account" className="underline">مسح الحساب</Link>
      </nav>
    </div>
  );
}
