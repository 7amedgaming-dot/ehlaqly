import type { Metadata } from 'next';
import LiveShop from '@/components/LiveShop';
import { publicShopLink } from '@/lib/server/shop-link';
import { shopLinkMetadata } from '@/lib/shop-link';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ preview?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  if ((await searchParams).preview === '1') return { robots: { index: false, follow: false } };
  const shop = await publicShopLink((await params).slug);
  return shop ? shopLinkMetadata(shop) : {};
}

export default async function ShopPage({ params }: Props) {
  const { slug } = await params;
  // The preview uses the signed-in staff session and is separately authorized by shop_public.
  return <LiveShop key={slug} slug={slug} />;
}
