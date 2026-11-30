'use client';
import IosBookingActions from '@/components/IosBookingActions';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { SERVICES, svcList } from '@/lib/catalog';
import ActiveBanner from '@/components/ActiveBanner';
import Icon from '@/components/Icon';
import InstallApp from '@/components/InstallApp';
import NearbyBarbers from '@/components/NearbyBarbers';
import NotifyPrompt from '@/components/NotifyPrompt';
import RateLastVisit from '@/components/RateVisit';
import MyLoyalty from '@/components/LoyaltyCard';
import { call, hasSession, sbAvailable } from '@/lib/sb';
import { usePrefs, useT } from '@/components/PrefsProvider';
import { fmtNum } from '@/lib/i18n';

type Last = { shop: string; slug: string; tab: string; services: string[][]; people: number; finished_at: string | null };

/** «احجز تاني»: the last finished visit (real data). Booking again re-checks prices and times on the shop page. */
function BookAgain() {
  const { t, prefs } = usePrefs();
  const [last, setLast] = useState<Last | null>(null);
  useEffect(() => {
    if (!sbAvailable) return;
    void hasSession().then(async (yes) => {
      if (!yes) return;
      const list = await call<Last[]>('my_bookings').catch(() => []);
      if (list.some((b) => b.tab === 'upcoming' || b.tab === 'in_progress')) return;   // already has one
      setLast(list.find((b) => b.tab === 'completed') ?? null);
    });
  }, []);
  if (!last) return null;
  const days = last.finished_at ? Math.floor((Date.now() - new Date(last.finished_at).getTime()) / 86400000) : null;
  const due = days != null && days >= 21;
  const what = last.people > 1 ? t('{n} أفراد', { n: last.people }) : svcList(last.services[0]);
  return (
    <section className={`again${due ? ' due' : ''}`} aria-label={t('احجز تاني')}>
      <div className="again-head"><Icon name={due ? 'bell' : 'clock'} size={20} /><b>{due ? t('جه وقت الحلاقة!') : t('احجز زي آخر مرة')}</b></div>
      <span className="muted">{last.shop} · {what}{days != null ? ` · ${t('من {n} يوم', { n: fmtNum(days, prefs.lang) })}` : ''}</span>
      <Link className="btn" href={`/s/${last.slug}#book`}>{t('احجز تاني في')}{' '}{last.shop}</Link>
    </section>
  );
}

const QUICK = [
  { href: '/explore', icon: 'pin', t: 'احجز دلوقتي', d: 'الحلاقين اللي جنبك' },
  { href: '/visit', icon: 'home', t: 'حلاق للبيت', d: 'عروض أسعار وإنت تختار' },
  { href: '/bookings', icon: 'ticket', t: 'حجوزاتي', d: 'دورك ومواعيدك' },
  { href: '/account', icon: 'gift', t: 'حسابي', d: 'الولاء والمفضلة' },
];

/**
 * Customer home: the customer's current booking first, quick actions, then the real barbers near them
 * (احلقلي shops, and nearby barbers from the open map with booking closed).
 */
export default function CustomerHome({ explore = false }: { explore?: boolean }) {
  const t = useT();
  const { me } = useSession();
  const hour = new Date().getHours();
  const hello = hour < 12 ? t('صباح الخير') : t('مساء الخير');

  return (
    <div className={explore ? 'c-pad explore-page' : 'c-pad'}>
      <header className="home-hello">
        <div className="grid gap-1">
          <h1 className="title">{explore ? t('احجز دورك عند الحلاق') : me.name ? t('{hello} يا {name}', { hello, name: me.name }) : hello}</h1>
          <span className="muted small">{me.loggedIn ? t('محتاج حلاقة النهارده؟') : t('اتفرج براحتك. هنطلب اسمك ورقمك لما تحجز.')}</span>
        </div>
        {explore && <Link href="/visit" className="btn sm ghost"><Icon name="home" size={18} />{t('حلاق للبيت')}</Link>}
      </header>

      <ActiveBanner />
      <IosBookingActions />

      {!explore && (
        <>
          <nav className="quick-grid" aria-label={t('اختصارات')}>
            {QUICK.map((q) => (
              <Link key={q.href} href={q.href} className="quick-card">
                <span className="quick-ico"><Icon name={q.icon} size={24} /></span>
                <b>{t(q.t)}</b>
                <span className="muted small">{t(q.d)}</span>
              </Link>
            ))}
          </nav>
          <RateLastVisit />
          <BookAgain />
          <NotifyPrompt />
          <InstallApp compact />
          <MyLoyalty />
        </>
      )}
      <NearbyBarbers />
    </div>
  );
}
