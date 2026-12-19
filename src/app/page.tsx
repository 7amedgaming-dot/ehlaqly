import type { Metadata } from 'next';
import HomeEntry from './HomeEntry';
import { SITE } from '@/lib/site';
import { LANDING_FAQ } from '@/components/landing/faq';

const title = 'احلقلي | حجز الحلاقة وإدارة محلات الحلاقة';
const description = 'احجز حلاقتك بسهولة مع احلقلي، ونظّم حجوزات محلك والدور والمبيعات والحسابات من مكان واحد.';
export const metadata: Metadata = {
  title, description,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', url: '/', siteName: 'احلقلي', locale: 'ar_EG', title, description,
    images: [{ url: '/brand/logo.png', width: 1254, height: 1254, alt: 'احلقلي' }] },
  twitter: { card: 'summary', title, description, images: ['/brand/logo.png'] },
};
const graph = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': SITE + '/#organization', name: 'Ehlaqly', alternateName: 'احلقلي', url: SITE, logo: SITE + '/brand/logo.png' },
    { '@type': 'WebSite', '@id': SITE + '/#website', url: SITE, name: 'احلقلي', alternateName: 'Ehlaqly', inLanguage: ['ar', 'en'], publisher: { '@id': SITE + '/#organization' } },
    // LP3-06: the questions the page really shows (Arabic, as on the page)
    { '@type': 'FAQPage', '@id': SITE + '/#faq', inLanguage: 'ar', mainEntity: LANDING_FAQ.map(([q, a]) => ({ '@type': 'Question', name: q[0], acceptedAnswer: { '@type': 'Answer', text: a[0] } })) },
  ],
};
export default function Page() {
  return <>
    <script id="ehlaqly-website-schema" type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, '\\u003c') }} />
    <HomeEntry />
  </>;
}
