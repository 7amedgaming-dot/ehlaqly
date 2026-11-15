'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApp } from '@/lib/store';
import { hasActiveTicket } from '@/lib/actions';
import Toasts from '@/components/Toasts';
import Icon from '@/components/Icon';
import { CustomerOnly } from '@/components/RoleGate';

/** Mobile app frame for customers: content + bottom tab bar + notifications. */
export default function CustomerShell({ children }: { children: React.ReactNode }) {
  const { s } = useApp();
  const path = usePathname();
  const active = hasActiveTicket(s);
  const homeHref = s.me.loggedIn ? '/' : '/explore';
  const tabs = [
    { href: homeHref, label: 'الرئيسية', icon: <Icon name="home" />, on: path === '/' || path === '/explore' || path.startsWith('/s/') },
    { href: '/ticket', label: 'دوري', icon: <Icon name="ticket" />, on: path.startsWith('/ticket') },
    { href: '/account', label: 'حسابي', icon: <Icon name="user" />, on: path.startsWith('/account') },
  ];
  return (
    <CustomerOnly>
    <div className="c-app">
      <Toasts audience="customer" />
      <main className="c-main">{children}</main>
      <nav className="bottom-nav" aria-label="القائمة">
        {tabs.map((t) => (
          <Link key={t.label} href={t.href} className={t.on ? 'on' : ''} aria-current={t.on ? 'page' : undefined}>
            {t.label === 'دوري' && active && <span className="dot" aria-label="عندك حجز شغال" />}
            {t.icon}
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
    </CustomerOnly>
  );
}
