'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApp } from '@/lib/store';
import { hasActiveTicket } from '@/lib/actions';
import Toasts from '@/components/Toasts';
import { IconHome, IconTicket, IconUser } from '@/components/icons';

export default function CustomerLayout({ children }: { children: React.ReactNode }) {
  const { s } = useApp();
  const path = usePathname();
  const active = hasActiveTicket(s);
  const tabs = [
    { href: '/', label: 'الرئيسية', icon: <IconHome />, on: path === '/' || path.startsWith('/s/') },
    { href: '/ticket', label: 'دوري', icon: <IconTicket />, on: path.startsWith('/ticket') },
    { href: '/account', label: 'حسابي', icon: <IconUser />, on: path.startsWith('/account') || path.startsWith('/login') },
  ];
  return (
    <div className="c-app">
      <Toasts audience="customer" />
      <main className="c-main">{children}</main>
      <nav className="bottom-nav" aria-label="القائمة">
        {tabs.map((t) => (
          <Link key={t.href} href={t.href} className={t.on ? 'on' : ''} aria-current={t.on ? 'page' : undefined}>
            {t.href === '/ticket' && active && <span className="dot" aria-label="عندك حجز شغال" />}
            {t.icon}
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
