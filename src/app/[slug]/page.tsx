'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { shopBySlug } from '@/lib/queue';

/** Short shop link the owner puts on Facebook or Instagram, e.g. ehlaqly.app/el-osta → the shop page. */
export default function ShortShopLink() {
  const { slug } = useParams<{ slug: string }>();
  const { s } = useApp();
  const router = useRouter();
  const shop = shopBySlug(s, decodeURIComponent(slug));
  useEffect(() => { if (shop) router.replace(`/s/${shop.slug}`); }, [shop, router]);
  if (shop) return null;
  return (
    <div className="c-pad" style={{ maxWidth: 480, margin: '0 auto' }}>
      <div className="empty">الصفحة دي مش موجودة.<Link className="btn sm" href="/">الرئيسية</Link></div>
    </div>
  );
}
