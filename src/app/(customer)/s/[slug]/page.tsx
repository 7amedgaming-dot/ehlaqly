import type { Metadata } from 'next';
import LiveShop, { type PublicShop } from '@/components/LiveShop';
import { publicShopLink } from '@/lib/server/shop-link';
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
  return <LiveShop key={slug} slug={slug} initial={isFullShop(shop) ? shop as PublicShop : undefined} />;
}
