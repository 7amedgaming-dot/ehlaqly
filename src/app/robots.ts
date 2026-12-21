import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/area-pages';

export default function robots(): MetadataRoute.Robots {
  return {
    // The /barber prefix also matches /barbers. Give the public pricing page a longer rule.
    rules: [{ userAgent: '*', allow: ['/', '/barbers'], disallow: ['/api/', '/admin', '/barber', '/r/', '/auth/', '/account', '/ticket', '/visit', '/phone'] }],
    sitemap: `${SITE}/sitemap.xml`,
  };
}
