import Link from 'next/link';
import HomeLogo from '@/components/HomeLogo';
import { SupportFooterLinks } from '@/components/SupportLinks';
import { SOCIAL } from '@/lib/support';
import './signature.css';

/**
 * LP3-06: the landing page's header and footer for the Arabic-only SEO pages (/barbers, /area/[area]).
 * Server-rendered, no language or theme switch (those pages stay Arabic); landing anchors point back to «/#…».
 * The page root must carry the `signature` class (colours and spacing).
 */
export function SeoHeader({ cta }: { cta: { href: string; label: string } }) {
  return <header className="signature-header">
    <div className="signature-nav-shell">
      <HomeLogo size={34} />
      <nav aria-label="القائمة الرئيسية" className="signature-nav seo-nav">
        <Link href="/">الرئيسية</Link><Link href="/barbers">للحلاقين</Link><Link href="/explore">للزبائن</Link><Link href="/login">دخول</Link>
      </nav>
      <div className="signature-nav-actions"><Link href={cta.href} className="btn sm signature-nav-cta">{cta.label}</Link></div>
    </div>
  </header>;
}

export function SeoFooter() {
  return <footer className="signature-footer">
    <div className="signature-wrap signature-footer-grid">
      <div><HomeLogo size={32} /><p>حجز أسهل للزبون، وإدارة أذكى للحلاق.</p></div>
      <div><h3>المنتج</h3><Link href="/explore">للزبائن</Link><Link href="/barbers">للحلاقين</Link><Link href="/#services">المميزات</Link><Link href="/#marketing">خدمات التسويق</Link></div>
      <div><h3>المساعدة</h3><Link href="/#help">الأسئلة الشائعة</Link><Link href="/about">عن احلقلي</Link><SupportFooterLinks />{SOCIAL.facebook && <a href={SOCIAL.facebook} target="_blank" rel="noopener noreferrer">فيسبوك</a>}{SOCIAL.instagram && <a href={SOCIAL.instagram} target="_blank" rel="noopener noreferrer">إنستجرام</a>}</div>
      <div><h3>الخصوصية والوصول</h3><Link href="/terms">الشروط</Link><Link href="/privacy">سياسة الخصوصية</Link><Link href="/delete-account">مسح الحساب</Link></div>
    </div>
    <div className="signature-wrap signature-copyright">© Ehlaqly · جميع الحقوق محفوظة</div>
  </footer>;
}
