'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { servicesLabel } from '@/lib/catalog';
import { hasActiveTicket, repeatLast, setReminder } from '@/lib/actions';
import ActiveBanner from '@/components/ActiveBanner';
import Icon from '@/components/Icon';
import InstallApp from '@/components/InstallApp';
import NearbyBarbers from '@/components/NearbyBarbers';
import NotifyPrompt from '@/components/NotifyPrompt';
import RateLastVisit from '@/components/RateVisit';
import MyLoyalty from '@/components/LoyaltyCard';

/**
 * Customer home: the customer's own booking first, then the real barbers near them
 * (احلقلي shops only, with Google photos and ratings when linked).
 */
export default function CustomerHome() {
  const { s, now, dispatch } = useApp();
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);

  const last = s.me.lastBooking;
  const lastShop = last ? s.shops.find((x) => x.id === last.shopId) : undefined;
  const due = s.me.reminderAt != null && now >= s.me.reminderAt;
  const showAgain = s.me.loggedIn && !hasActiveTicket(s) && !!last && !!lastShop;
  const again = () => { const e = dispatch((st, r) => repeatLast(st, r)); if (e) setErr(e); else router.push('/ticket'); };
  const hour = new Date(now).getHours();
  const hello = hour < 12 ? 'صباح الخير' : 'مساء الخير';

  return (
    <div className="c-pad">
      <header className="between">
        <div>
          <h1 className="title">{s.me.loggedIn ? `${hello} يا ${s.me.name}` : 'احجز دورك عند الحلاق'}</h1>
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
      <MyLoyalty />

      {showAgain && (
        <section className={`again${due ? ' due' : ''}`} aria-label="احجز زي آخر مرة">
          <div className="again-head"><Icon name={due ? 'bell' : 'clock'} size={20} /><b>{due ? 'جه وقت الحلاقة!' : 'احجز زي آخر مرة'}</b></div>
          <span className="muted">{lastShop!.name} · {last!.members.length > 1 ? `${last!.members.length} أفراد` : servicesLabel(last!.members[0])}</span>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="row">
            <button className="btn" onClick={again}>احجز نفس الحجز</button>
            {due && <button className="btn ghost" style={{ width: 'auto' }} onClick={() => dispatch((st, r) => setReminder(st, r, 7))}>بعد أسبوع</button>}
          </div>
        </section>
      )}

      <Link href="/visit" className="home-cta">
        <span className="who-ico sm"><Icon name="home" size={26} /></span>
        <span><b>اطلب حلاق للبيت</b><span className="muted small">اكتب طلبك، والحلاقين يبعتولك عروض أسعار وإنت تختار.</span></span>
        <Icon name="chevron" size={20} />
      </Link>

      <NearbyBarbers />
    </div>
  );
}
