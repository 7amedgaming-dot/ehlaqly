'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/store';
import { SERVICES, svcLabel } from '@/lib/catalog';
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
  const what = last.people > 1 ? `${last.people} أفراد` : last.services[0].map((k) => svcLabel(k)).join(' + ');
  return (
    <section className={`again${due ? ' due' : ''}`} aria-label="احجز تاني">
      <div className="again-head"><Icon name={due ? 'bell' : 'clock'} size={20} /><b>{due ? 'جه وقت الحلاقة!' : 'احجز زي آخر مرة'}</b></div>
      <span className="muted">{last.shop} · {what}{days != null ? ` · من ${days.toLocaleString('ar-EG')} يوم` : ''}</span>
      <Link className="btn" href={`/s/${last.slug}#book`}>احجز تاني في {last.shop}</Link>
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
export default function CustomerHome() {
  const { s, now } = useApp();
  const hour = new Date(now).getHours();
  const hello = hour < 12 ? 'صباح الخير' : 'مساء الخير';

  return (
    <div className="c-pad">
      <header className="home-hello">
        <div className="grid gap-1">
          <h1 className="title">{s.me.loggedIn ? `${hello}${s.me.name ? ` يا ${s.me.name}` : ''}` : 'احجز دورك عند الحلاق'}</h1>
          <span className="muted small">{s.me.loggedIn ? 'محتاج حلاقة النهارده؟' : 'اتفرج براحتك. هنطلب اسمك ورقمك لما تحجز.'}</span>
        </div>
        {!s.me.loggedIn && <Link href="/login?as=customer" className="btn sm" style={{ width: 'auto' }}>دخول</Link>}
      </header>

      <ActiveBanner />

      <nav className="quick-grid" aria-label="اختصارات">
        {QUICK.map((q) => (
          <Link key={q.href} href={q.href} className="quick-card">
            <span className="quick-ico"><Icon name={q.icon} size={24} /></span>
            <b>{q.t}</b>
            <span className="muted small">{q.d}</span>
          </Link>
        ))}
      </nav>

      <RateLastVisit />
      <BookAgain />
      <NotifyPrompt />
      <InstallApp compact />
      <MyLoyalty />

      <NearbyBarbers />
    </div>
  );
}
