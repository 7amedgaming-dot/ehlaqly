'use client';
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { PLAY_URL } from '@/lib/support';
import { usePrefs } from '@/lib/prefs-context';

/** QR to احلقلي on Google Play, for a computer visitor to scan with their phone. */
export default function DownloadQr() {
  const ref = useRef<HTMLDivElement>(null);
  const [qr, setQr] = useState('');
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const url = PLAY_URL;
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
  return <div ref={ref} className="signature-download-qr" data-testid="play-download-qr">
    <a href={PLAY_URL} target="_blank" rel="noopener noreferrer" aria-label={en ? 'Ehlaqly on Google Play' : 'احلقلي على Google Play'}>
      {qr && <Image src={qr} unoptimized width={128} height={128} alt={en ? 'QR code for Ehlaqly on Google Play' : 'كود احلقلي على Google Play'} />}
      <span>{en ? 'Scan to get it on Google Play' : 'امسح الكود ونزّله من Google Play'}</span>
    </a>
  </div>;
}
