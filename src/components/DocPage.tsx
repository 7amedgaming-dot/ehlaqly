import Link from 'next/link';
import { SUPPORT } from '@/lib/support';

/** Simple page frame for the website's text pages (privacy, delete account). */
export default function DocPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-wrap lp-top-in">
          <Link href="/" className="lp-logo"><span className="pole" aria-hidden="true" style={{ height: 28, width: 9 }} />احلقلي</Link>
          <Link href="/" className="lp-link">الرئيسية</Link>
        </div>
      </header>
      <main className="lp-wrap doc">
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
        <span className="lp-logo small-logo"><span className="pole" aria-hidden="true" style={{ height: 22, width: 8 }} />احلقلي</span>
        <nav className="foot-links" aria-label="روابط الموقع">
          <Link href="/barbers">للحلاقين</Link>
          <Link href="/terms">الشروط</Link>
          <Link href="/privacy">سياسة الخصوصية</Link>
          <Link href="/delete-account">مسح الحساب</Link>
          {SUPPORT.whatsapp && <a href={`https://wa.me/${SUPPORT.whatsapp}`} target="_blank" rel="noreferrer">الدعم على واتساب</a>}
          {SUPPORT.email && <a href={`mailto:${SUPPORT.email}`}>{SUPPORT.email}</a>}
        </nav>
        <span className="muted small">© احلقلي</span>
      </div>
    </footer>
  );
}
