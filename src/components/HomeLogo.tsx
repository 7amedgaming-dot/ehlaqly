import Link from 'next/link';
import LogoMark from '@/components/Logo';

/**
 * The احلقلي logo, always a link to the home page ("/"). Signed-in barbers and admins are sent
 * on from "/" to their own screens, so this is the right target for everyone.
 */
export default function HomeLogo({ size = 34, sub, className = '' }: { size?: number; sub?: string; className?: string }) {
  return (
    <Link href="/" className={`home-logo ${className}`} aria-label="احلقلي، الصفحة الرئيسية">
      <LogoMark size={size} className="home-logo-mark" />
      <span className="home-logo-text">
        <span className="home-logo-name">احلقلي</span>
        {sub && <span className="home-logo-sub">{sub}</span>}
      </span>
    </Link>
  );
}
