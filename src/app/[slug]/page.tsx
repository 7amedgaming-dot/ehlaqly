import { redirect } from 'next/navigation';

/**
 * Short shop link the owner puts on Facebook or Instagram, e.g. ehlaqly.com/el-osta → the shop page.
 * The shop page itself shows «not found» for a name that is not a shop.
 */
export default async function ShortShopLink({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  redirect(`/s/${encodeURIComponent(decodeURIComponent(slug))}`);
}
