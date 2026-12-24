'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGlassNav } from './GlassNav';
import { useSlide } from './useSlide';
import Icon from '@/components/Icon';
import HomeLogo from '@/components/HomeLogo';
import Assistant from '@/components/Assistant';
import HeaderTools from '@/components/HeaderTools';
import LocationGate from '@/components/LocationGate';
import { CustomerOnly } from '@/components/RoleGate';
import { hasSession, sbAvailable } from '@/lib/sb';
import { myBookings } from '@/lib/my-bookings';
import { useLive } from '@/lib/live';
import { useT } from '@/lib/prefs-context';
import { useOptionalSession } from '@/lib/session';
import { showAccountTools } from './customer-header';

/** How many of my real bookings are coming up or running (for the dot on «حجوزاتي»). */
function useActiveCount() {
  const [signed, setSigned] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => { if (sbAvailable) void hasSession().then(setSigned); }, []);
  const load = useCallback(async () => {
    if (!signed) return;
    const list = await myBookings<{ tab: string }>().catch(() => []);
    setN(list.filter((b) => b.tab === 'upcoming' || b.tab === 'in_progress').length);
  }, [signed]);
  useLive(load, [{ table: 'mine' }], 60000, signed);   // loads at once when signed in, then live
  return n;
}

/** Customer frame with mobile tabs and a desktop header. */
export default function CustomerShell({ children }: { children: React.ReactNode }) {
  const t = useT();
  const path = usePathname();
  const active = useActiveCount();
  const me = useOptionalSession()?.me;
  const tabs = [
    // three tabs (owner's master plan R22.1): nearby shops and the map are part of «الرئيسية»
    { href: '/', label: t('الرئيسية'), icon: 'home', on: path === '/' || path === '/explore' || path.startsWith('/s/') || path.startsWith('/area/') },
    { href: '/bookings', label: t('حجوزاتي'), icon: 'ticket', on: path.startsWith('/bookings') || path.startsWith('/r/') || path.startsWith('/ticket') },
    { href: '/account', label: t('حسابي'), icon: 'user', on: path.startsWith('/account') || path === '/settings' },
  ];
  const tab = tabs.findIndex((tb) => tb.on);
  const glass = useGlassNav('customer', tabs.length, tab);
  const main = useRef<HTMLElement>(null);
  const root = ['/', '/explore', '/bookings', '/account'].includes(path);
  useSlide(main, path, (tab < 0 ? tabs.length : tab) + (root ? 0 : 0.5));
  return (
    <CustomerOnly><LocationGate>
      <div data-compact-nav={glass.compact || undefined} className={`c-app${path === '/explore' ? ' c-explore' : ''}`}>
        <header className="c-top">
          <HomeLogo size={30} />
          {glass.toggle}
          <nav {...glass.nav} className="bottom-nav three" aria-label={t('القائمة')}>
            {glass.lens}
            {tabs.map((tb) => (
              <Link key={tb.href} href={tb.href} title={glass.compact ? tb.label : undefined} className={tb.on ? 'on' : ''} aria-current={tb.on ? 'page' : undefined}>
                {tb.href === '/bookings' && active > 0 && <span className="dot" aria-label={t('{n} حجز شغال', { n: active })} />}
                <Icon name={tb.icon} />
                <span className="glass-nav-label">{t(tb.label)}</span>
              </Link>
            ))}
          </nav>
          <div className="c-header-actions">{showAccountTools(path) && <HeaderTools />}</div>
        </header>
        <main ref={main} id="main" tabIndex={-1} className="c-main">{children}</main>
        {me?.loggedIn && me.role === 'customer' && <Assistant role="customer" button={tab === 2} />}
      </div>
    </LocationGate></CustomerOnly>
  );
}
