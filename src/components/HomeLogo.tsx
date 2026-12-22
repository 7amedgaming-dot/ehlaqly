'use client';
import Link from 'next/link';
import { useT } from '@/lib/prefs-context';
import LogoMark from '@/components/Logo';

/**
 * The احلقلي logo, always a link to the home page ("/"). Signed-in barbers and admins are sent
 * on from "/" to their own screens, so this is the right target for everyone.
 */
export default function HomeLogo({ size = 30, sub, className = '' }: { size?: number; sub?: string; className?: string }) {
  const t = useT();
  return (
    <Link href="/" className={`home-logo ${className}`} aria-label={sub ? `${t('احلقلي')} ${t(sub)} · ${t('الصفحة الرئيسية')}` : t('احلقلي، الصفحة الرئيسية')}>
      <LogoMark size={size} className="home-logo-mark" />
      <span className="home-logo-text">
        <span className="home-logo-name">{t('احلقلي')}</span>
        {sub && <span className="home-logo-sub">{t(sub)}</span>}
      </span>
    </Link>
  );
}
