'use client';
import { useParams } from 'next/navigation';
import LiveShop from '@/components/LiveShop';

export default function ShopPreview() {
  const { slug } = useParams<{ slug: string }>();
  return <LiveShop slug={decodeURIComponent(slug)} preview />;
}
