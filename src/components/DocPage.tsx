import Link from 'next/link';
import { SupportFooterLinks } from '@/components/SupportLinks';
import HomeLogo from '@/components/HomeLogo';

/** Simple page frame for the website's text pages (privacy, delete account). */
export default function DocPage({ title, children, arabicOnly }: { title: string; children: React.ReactNode; arabicOnly?: boolean }) {
  return (
    // Arabic-only pages keep RTL even when the visitor picked English (<html dir> is then ltr)
    <div className="lp" {...(arabicOnly ? { dir: 'rtl', lang: 'ar' } : {})}>
      <header className="lp-top">
        <div className="lp-wrap lp-top-in">
          <HomeLogo />
          <Link href="/" className="lp-link">الرئيسية</Link>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="lp-wrap doc">
        <h1>{title}</h1>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="lp-foot">
      <div className="lp-wrap foot-in">
        <HomeLogo size={28} className="small" />
        <nav className="foot-links" aria-label="روابط الموقع">
          <Link href="/barbers">للحلاقين</Link>
          <Link href="/terms">الشروط</Link>
          <Link href="/privacy">سياسة الخصوصية</Link>
          <Link href="/delete-account">مسح الحساب</Link>
          <SupportFooterLinks />
        </nav>
        <span className="muted small">© احلقلي</span>
      </div>
    </footer>
  );
}
