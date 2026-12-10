import type { Metadata } from 'next';
import { SITE } from '@/lib/area-pages';

type PublicLinkShop = { name: string; area: string; photos: string[]; slug: string };

export function shopLinkMetadata(shop: PublicLinkShop): Metadata {
  const title = `${shop.name} | احلقلي`;
  const description = `احجز دورك عند ${shop.name}${shop.area ? ` في ${shop.area}` : ''} وشوف المواعيد المتاحة.`;
  const url = `${SITE}/s/${encodeURIComponent(shop.slug)}`;
  const photo = shop.photos?.find((value) => value.startsWith('https://'));
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { title, description, url, locale: 'ar_EG', type: 'website', siteName: 'احلقلي', images: [photo ?? '/brand/logo.png'] },
  };
}

export type ShopLinkData = PublicLinkShop;

/** A whole shop_public reply (not an error, a hidden shop, or a reply of another shape): only then is it the page's first paint. */
export function isFullShop(x: unknown): boolean {
  const s = x as { id?: unknown; slug?: unknown; name?: unknown; services?: unknown; chairs?: unknown; photos?: unknown } | null;
  return !!s && typeof s === 'object' && typeof s.id === 'string' && typeof s.slug === 'string' && typeof s.name === 'string'
    && Array.isArray(s.services) && Array.isArray(s.chairs) && Array.isArray(s.photos);
}
