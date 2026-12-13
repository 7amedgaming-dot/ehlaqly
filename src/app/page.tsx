import type { Metadata } from 'next';
import HomeEntry from './HomeEntry';
import { SITE } from '@/lib/site';

const title = 'إحلقلي | حجز الحلاقة وإدارة محلات الحلاقة';
const description = 'احجز حلاقتك بسهولة مع إحلقلي، ونظّم حجوزات محلك والدور والمبيعات والحسابات من مكان واحد.';
export const metadata: Metadata = {
  title, description,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', url: '/', siteName: 'إحلقلي', locale: 'ar_EG', title, description,
    images: [{ url: '/brand/logo.png', width: 1254, height: 1254, alt: 'إحلقلي' }] },
  twitter: { card: 'summary', title, description, images: ['/brand/logo.png'] },
};
const graph = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': SITE + '/#organization', name: 'Ehlaqly', alternateName: 'إحلقلي', url: SITE, logo: SITE + '/brand/logo.png' },
    { '@type': 'WebSite', '@id': SITE + '/#website', url: SITE, name: 'إحلقلي', alternateName: 'Ehlaqly', inLanguage: ['ar', 'en'], publisher: { '@id': SITE + '/#organization' } },
  ],
};
export default function Page() {
  return <>
    <script id="ehlaqly-website-schema" type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, '\\u003c') }} />
    <HomeEntry />
  </>;
}
