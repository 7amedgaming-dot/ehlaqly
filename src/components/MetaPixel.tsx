'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { installPixel, pixelId, privatePath } from '@/lib/pixel';

/** Meta Pixel (ads measurement): one PageView per page. Nothing loads without NEXT_PUBLIC_META_PIXEL_ID. */
export default function MetaPixel() {
  const id = pixelId();
  const path = usePathname();
  useEffect(() => {
    if (!/^\d+$/.test(id)) return;
    installPixel(id);
    if (path && !privatePath(path)) (window as unknown as { fbq: (...a: unknown[]) => void }).fbq('track', 'PageView');
  }, [id, path]);
  return null;
}
