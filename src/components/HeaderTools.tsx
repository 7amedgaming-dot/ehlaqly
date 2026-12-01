'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useOptionalSession } from '@/lib/session';
import { setView, type Area } from '@/lib/auth';
import { useT, usePrefs } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';

const VIEWS: { v: Area; href: string; label: string; icon: string }[] = [
  { v: 'admin', href: '/admin', label: 'أدمن', icon: 'shield' },
  { v: 'barber', href: '/barber', label: 'حلاق', icon: 'scissors' },
  { v: 'customer', href: '/', label: 'زبون', icon: 'user' },
];

/** The owner's admin account: switch between the admin, barber and customer screens. */
export function RoleSwitch() {
  const me = useOptionalSession()?.me;
  const t = useT();
  const path = usePathname();
  if (!me?.loggedIn || me.role !== 'admin') return null;
  const on: Area = path.startsWith('/admin') ? 'admin' : path.startsWith('/barber') ? 'barber' : 'customer';
  return (
    <nav className="role-switch" aria-label={t('عرض كـ')}>
      {VIEWS.map((x) => (
        <Link key={x.v} href={x.href} className={on === x.v ? 'on' : ''} aria-current={on === x.v ? 'page' : undefined} onClick={() => setView(x.v)}>
          <Icon name={x.icon} size={14} />{t(x.label)}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Right side of every header: the role switcher (admins) and the light / dark toggle. Settings, notifications and
 * sign-out live in «المزيد» (barber) and «حسابي» (customer), not in the header (owner's master plan R3.3).
 */
/** Light ↔ dark in one tap (the full choice, incl. «زي الموبايل», is in the settings). */
function ThemeToggle() {
  const t = useT();
  const { prefs, setPrefs } = usePrefs();
  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  return (
    <button type="button" className="icon-link" style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer' }}
      aria-label={dark ? t('فاتح') : t('غامق')} title={dark ? t('فاتح') : t('غامق')} onClick={() => setPrefs({ theme: dark ? 'light' : 'dark' })}>
      <Icon name={dark ? 'sun' : 'moon'} size={22} /></button>
  );
}

export default function HeaderTools() {
  const t = useT();
  return (
    <span className="row" style={{ gap: 6 }}>
      <RoleSwitch />
      <ThemeToggle />
    </span>
  );
}
