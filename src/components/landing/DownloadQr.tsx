'use client';
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { SITE } from '@/lib/site';
import { usePrefs } from '@/lib/prefs-context';

/** Official Android download information page, not a claim that Google Play is live. */
export default function DownloadQr() {
  const ref = useRef<HTMLDivElement>(null);
  const [qr, setQr] = useState('');
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const url = SITE + '/app';
  useEffect(() => {
    let live = true, started = false;
    const load = () => {
      if (started) return;
      started = true;
      void import('qrcode').then(({ default: QRCode }) => QRCode.toDataURL(url, { width: 256, margin: 4, errorCorrectionLevel: 'M' }))
        .then(value => { if (live) setQr(value); }).catch(() => {});
    };
    if (!ref.current || !('IntersectionObserver' in window)) { load(); return () => { live = false; }; }
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: '200px' });
    io.observe(ref.current);
    return () => { live = false; io.disconnect(); };
  }, [url]);
  return <div ref={ref} className="signature-download-qr" data-testid="apk-download-qr">
    <a href="/app" aria-label={en ? 'Official Android download' : 'تحميل أندرويد الرسمي'}>
      {qr && <Image src={qr} unoptimized width={128} height={128} alt={en ? 'QR code for Android APK instructions' : 'كود تحميل احلقلي للأندرويد'} />}
      <span>{en ? 'Scan for Android APK' : 'امسح الكود لتحميل APK للأندرويد'}</span>
    </a>
  </div>;
}
