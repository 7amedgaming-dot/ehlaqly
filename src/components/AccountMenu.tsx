'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { nativeAppInfo } from '@/lib/native';
import { version as webVersion } from '../../package.json';

type Row = { icon: string; label: string };
type Action = ({ href: string; onClick?: never } | { href?: never; onClick: () => void }) & {
  danger?: boolean; expanded?: boolean; controls?: string;
};

function RowContent({ icon, label, end }: Row & { end: string }) {
  return <>
    <span className="row account-label"><Icon name={icon} size={20} />{label}</span>
    <Icon name={end} size={18} className="account-arrow" />
  </>;
}

export function AccountRow({ icon, label, href, onClick, danger, expanded, controls }: Row & Action) {
  const className = `set-row account-row${danger ? ' danger' : ''}`;
  const content = <RowContent icon={icon} label={label} end={expanded ? 'chevronDown' : 'chevron'} />;
  return href
    ? <Link className={className} href={href}>{content}</Link>
    : <button type="button" className={className} onClick={onClick} aria-expanded={expanded} aria-controls={controls}>{content}</button>;
}

export function AccountDisclosure({ icon, label, children, lazy = false }: Row & { children: ReactNode; lazy?: boolean }) {
  const [visited, setVisited] = useState(false);
  return (
    <details className="account-disclosure" onToggle={lazy ? (event) => {
      if (event.currentTarget.open) setVisited(true);
    } : undefined}>
      <summary className="set-row account-row"><RowContent icon={icon} label={label} end="chevron" /></summary>
      {(!lazy || visited) && <div className="grid gap-2 account-panel">{children}</div>}
    </details>
  );
}

export function AccountSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="account-section" aria-label={title}>
      {title && <h2 className="set-h">{title}</h2>}
      <div className="set-group account-menu">{children}</div>
    </section>
  );
}

export function AccountSettings({ notifications, accountType }: { notifications?: ReactNode; accountType?: ReactNode }) {
  const t = useT();
  return (
    <AccountSection title={t('الإعدادات')}>
      {notifications
        ? <AccountDisclosure icon="bell" label={t('الإشعارات')}>{notifications}
            <Link href="/settings#s-notify" className="link-btn">{t('إعدادات الإشعارات')}</Link>
          </AccountDisclosure>
        : <AccountRow icon="bell" label={t('الإشعارات')} href="/settings#s-notify" />}
      <AccountRow icon="map" label={t('اللغة')} href="/settings#s-lang" />
      <AccountRow icon="sun" label={t('المظهر')} href="/settings#s-look" />
      <AccountDisclosure icon="shield" label={t('الخصوصية والأمان')}>
        {accountType}
        <AccountRow icon="receipt" label={t('الشروط')} href="/terms" />
        <AccountRow icon="shield" label={t('سياسة الخصوصية')} href="/privacy" />
        <AccountRow icon="trash" label={t('مسح الحساب')} href="/delete-account" danger />
      </AccountDisclosure>
    </AccountSection>
  );
}

export function AccountEnd({ onSignOut }: { onSignOut: () => void }) {
  const t = useT();
  const [nativeVersion, setNativeVersion] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    void nativeAppInfo().then((info) => {
      // the build tells which Google Play version this phone has (every version is called 2.0)
      if (mounted && info?.version) setNativeVersion(info.build ? `${info.version} (${info.build})` : info.version);
    });
    return () => { mounted = false; };
  }, []);
  return (
    <div className="grid gap-2">
      <AccountSection>
        <AccountRow icon="logout" label={t('تسجيل الخروج')} onClick={onSignOut} danger />
      </AccountSection>
      <small className="muted account-version">{nativeVersion
        ? t('الإصدار {version}', { version: nativeVersion })
        : t('إصدار الويب {version}', { version: webVersion })}</small>
    </div>
  );
}
