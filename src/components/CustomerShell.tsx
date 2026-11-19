'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import Toasts from '@/components/Toasts';
import Icon from '@/components/Icon';
import HomeLogo from '@/components/HomeLogo';
import { CustomerOnly } from '@/components/RoleGate';
import { call, hasSession, sbAvailable } from '@/lib/sb';
import { useLive } from '@/lib/live';

/** How many of my real bookings are coming up or running (for the dot on «حجوزاتي»). */
function useActiveCount() {
  const [signed, setSigned] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => { if (sbAvailable) void hasSession().then(setSigned); }, []);
  const load = useCallback(async () => {
    if (!signed) return;
    const list = await call<{ tab: string }[]>('my_bookings').catch(() => []);
    setN(list.filter((b) => b.tab === 'upcoming' || b.tab === 'in_progress').length);
  }, [signed]);
  useLive(load, [{ table: 'mine' }], 60000, signed);
  useEffect(() => { void load(); }, [load]);
  return n;
}

/** Mobile app frame for customers: content + bottom tab bar + notifications. */
export default function CustomerShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const active = useActiveCount();
  const tabs = [
    { href: '/', label: 'الرئيسية', icon: 'home', on: path === '/' },
    { href: '/explore', label: 'اكتشف', icon: 'search', on: path === '/explore' || path.startsWith('/s/') || path.startsWith('/area/') },
    { href: '/bookings', label: 'حجوزاتي', icon: 'ticket', on: path.startsWith('/bookings') || path.startsWith('/r/') || path.startsWith('/ticket') },
    { href: '/account', label: 'حسابي', icon: 'user', on: path.startsWith('/account') },
  ];
  return (
    <CustomerOnly>
    <div className="c-app">
      <Toasts audience="customer" />
      <header className="c-top"><HomeLogo size={30} /></header>
      <main className="c-main">{children}</main>
      <nav className="bottom-nav four" aria-label="القائمة">
        {tabs.map((t) => (
          <Link key={t.label} href={t.href} className={t.on ? 'on' : ''} aria-current={t.on ? 'page' : undefined}>
            {t.label === 'حجوزاتي' && active > 0 && <span className="dot" aria-label={`${active} حجز شغال`} />}
            <Icon name={t.icon} />
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
    </CustomerOnly>
  );
}
