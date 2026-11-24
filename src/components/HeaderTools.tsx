'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useOptionalSession } from '@/lib/session';
import { setView, type Area } from '@/lib/auth';
import { useT } from '@/components/PrefsProvider';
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

/** Right side of every header: the role switcher (admins) and the Settings gear. */
export default function HeaderTools() {
  const t = useT();
  return (
    <span className="row" style={{ gap: 6 }}>
      <RoleSwitch />
      <Link href="/settings" className="icon-link" aria-label={t('الإعدادات')} title={t('الإعدادات')}><Icon name="gear" size={22} /></Link>
    </span>
  );
}
