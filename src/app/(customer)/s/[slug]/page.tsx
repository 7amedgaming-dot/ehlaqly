import type { Metadata } from 'next';
import LiveShop, { type PublicShop } from '@/components/LiveShop';
import type { DayHours } from '@/components/barber/HoursEditor';
import { publicShopHours, publicShopLink } from '@/lib/server/shop-link';
import { isFullShop, shopLinkMetadata } from '@/lib/shop-link';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ preview?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  if ((await searchParams).preview === '1') return { robots: { index: false, follow: false } };
  const shop = await publicShopLink((await params).slug);
  return shop ? shopLinkMetadata(shop) : {};
}

export default async function ShopPage({ params, searchParams }: Props) {
  const { slug } = await params;
  // The preview uses the signed-in staff session and is separately authorized by shop_public, so it loads in the browser.
  // A public shop is read on the server (anon, the same shop_public reply every visitor gets) so its first paint has content.
  const shop = (await searchParams).preview === '1' ? undefined : await publicShopLink(slug);
  const full = isFullShop(shop) ? shop as PublicShop : undefined;
  // Its hours too: «open until …» is then in the first paint instead of replacing «open now» once the page has loaded,
  // which made that line the shop page's late Largest Contentful Paint. No hours (error, timeout): the browser reads them as before.
  const hours = full ? await publicShopHours(full.id) : undefined;
  const week = Array.isArray(hours) && hours.length === 7 ? hours as DayHours[] : undefined;
  return <LiveShop key={slug} slug={slug} initial={full} initialWeek={week} />;
}
