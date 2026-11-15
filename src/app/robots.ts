import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/area-pages';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/admin', '/barber', '/r/', '/auth/', '/account', '/ticket', '/visit'] }],
    sitemap: `${SITE}/sitemap.xml`,
  };
}
