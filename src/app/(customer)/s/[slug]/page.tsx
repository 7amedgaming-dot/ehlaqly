'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import LiveShop from '@/components/LiveShop';
import { sbAvailable } from '@/lib/sb';

/** Shop page: photos, prices, reviews and booking, all from the database (LiveShop). */
export default function ShopPage() {
  const { slug } = useParams<{ slug: string }>();
  if (!sbAvailable) return <div className="c-pad"><div className="empty">المحل ده مش موجود.<Link className="btn sm" href="/">رجوع للرئيسية</Link></div></div>;
  return <LiveShop slug={decodeURIComponent(slug)} />;
}
