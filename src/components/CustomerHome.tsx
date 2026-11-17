'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/store';
import { SERVICES } from '@/lib/catalog';
import ActiveBanner from '@/components/ActiveBanner';
import Icon from '@/components/Icon';
import InstallApp from '@/components/InstallApp';
import NearbyBarbers from '@/components/NearbyBarbers';
import NotifyPrompt from '@/components/NotifyPrompt';
import RateLastVisit from '@/components/RateVisit';
import MyLoyalty from '@/components/LoyaltyCard';
import { call, hasSession, sbAvailable } from '@/lib/sb';

type Last = { shop: string; slug: string; tab: string; services: string[][]; people: number; finished_at: string | null };

/** «احجز تاني»: the last finished visit (real data). Booking again re-checks prices and times on the shop page. */
function BookAgain() {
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
  const what = last.people > 1 ? `${last.people} أفراد` : last.services[0].map((k) => SERVICES[k as keyof typeof SERVICES]?.name ?? k).join(' + ');
  return (
    <section className={`again${due ? ' due' : ''}`} aria-label="احجز تاني">
      <div className="again-head"><Icon name={due ? 'bell' : 'clock'} size={20} /><b>{due ? 'جه وقت الحلاقة!' : 'احجز زي آخر مرة'}</b></div>
      <span className="muted">{last.shop} · {what}{days != null ? ` · من ${days.toLocaleString('ar-EG')} يوم` : ''}</span>
      <Link className="btn" href={`/s/${last.slug}#book`}>احجز تاني في {last.shop}</Link>
    </section>
  );
}

/**
 * Customer home: the customer's current booking first, then the real barbers near them
 * (احلقلي shops, and nearby barbers from the open map with booking closed).
 */
export default function CustomerHome() {
  const { s, now } = useApp();
  const hour = new Date(now).getHours();
  const hello = hour < 12 ? 'صباح الخير' : 'مساء الخير';

  return (
    <div className="c-pad">
      <header className="between">
        <div>
          <h1 className="title">{s.me.loggedIn ? `${hello}${s.me.name ? ` يا ${s.me.name}` : ''}` : 'احجز دورك عند الحلاق'}</h1>
          {!s.me.loggedIn && <span className="muted small">اتفرج على الحلاقين براحتك. هنطلب اسمك ورقمك لما تحجز.</span>}
        </div>
        {s.me.loggedIn
          ? <Link href="/account" className="points num" aria-label="حسابي"><Icon name="user" size={16} />حسابي</Link>
          : <Link href="/login?as=customer" className="btn sm">دخول</Link>}
      </header>

      <ActiveBanner />
      <InstallApp compact />
      <NotifyPrompt />
      <RateLastVisit />
      <BookAgain />
      <MyLoyalty />

      <Link href="/visit" className="home-cta">
        <span className="who-ico sm"><Icon name="home" size={26} /></span>
        <span><b>اطلب حلاق للبيت</b><span className="muted small">اكتب طلبك، والحلاقين يبعتولك عروض أسعار وإنت تختار.</span></span>
        <Icon name="chevron" size={20} />
      </Link>

      <NearbyBarbers />
    </div>
  );
}
