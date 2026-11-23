import { redirect } from 'next/navigation';

/**
 * Short shop link, e.g. ehlaqly.com/s-1a2b3c4d5e → the shop page. It used to look the name up in the old
 * demo store only, so a real shop always showed «not found». The shop page itself shows «not found» for
 * anything that is not a shop.
 */
export default async function ShortShopLink({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  redirect(`/s/${encodeURIComponent(decodeURIComponent(slug))}`);
}
