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
