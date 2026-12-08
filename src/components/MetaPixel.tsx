'use client';
import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { pixelId, privatePath } from '@/lib/pixel';

/** Meta Pixel base code (ads measurement). Nothing loads without NEXT_PUBLIC_META_PIXEL_ID. */
export default function MetaPixel() {
  const id = pixelId();
  const path = usePathname();
  useEffect(() => {
    const f = (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq;
    if (id && f && path && !privatePath(path)) f('track', 'PageView');
  }, [id, path]);
  if (!/^\d+$/.test(id)) return null;
  // autoConfig off: Meta doesn't read button text / page fields on its own; PageView comes from the effect above
  return (
    <Script id="meta-pixel" strategy="afterInteractive">{`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('set','autoConfig',false,'${id}');fbq('init','${id}');if(!/^\\/(share|auth)(\\/|$)/.test(location.pathname))fbq('track','PageView');`}</Script>
  );
}
