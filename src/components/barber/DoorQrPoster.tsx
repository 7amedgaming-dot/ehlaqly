'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import Icon from '@/components/Icon';
import Image from 'next/image';
import { useT } from '@/lib/prefs-context';
import { SITE } from '@/lib/site';
import './door-qr-brand.css';

/** The same shop-specific referral link is used for the QR and WhatsApp. */
export function doorQrUrl(slug: string) {
  return `${SITE}/s/${slug}?r=1`;
}

function Poster({ name, url, svg }: { name: string; url: string; svg: string }) {
  const t = useT();
  return (
    <div className="door-qr-paper door-qr-branded">
      <svg className="door-qr-art" viewBox="0 0 210 297" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path fill="#09285F" d="M0 0H63Q25 17 0 62Z"/>
        <path fill="#0054D9" d="M0 0H43Q20 14 0 36Z"/>
        <path fill="#EF3848" d="M65 0H71Q35 12 20 40Q39 12 65 0Z"/>
        <path fill="#09285F" d="M210 241V297H55Q162 296 210 241Z"/>
        <path fill="#0054D9" d="M210 239V279Q162 296 55 297H45Q159 288 210 239Z"/>
        <path fill="#EF3848" d="M191 249Q171 274 137 285Q170 277 191 249Z"/>
      </svg>
      <div className="door-qr-frame">
        <header className="door-qr-brand">
          <Image src="/icon.svg" alt={t('احلقلي')} width={60} height={60} unoptimized loading="eager" />
          <span>{t('احلقلي')}</span>
        </header>
        <div className="door-qr-heading">
          <b className="door-qr-name">{name}</b>
          <strong>{t('احجز دورك دلوقتي')}</strong>
          <span>{t('احجز دورك من موبايلك ومتستناش')}</span>
        </div>
        <div className="door-qr-code" role="img" aria-label={t('QR على باب المحل')}>
          {svg ? <div dangerouslySetInnerHTML={{ __html: svg }} /> : <span>{t('بنجهّز الملف...')}</span>}
        </div>
        <div className="door-qr-instructions">
          <b>{t('صوّر الكود بكاميرا الموبايل')}</b>
          <div className="door-qr-steps">
            <span><i>1</i>{t('افتح الكاميرا')}</span>
            <span><i>2</i>{t('امسح الكود')}</span>
            <span><i>3</i>{t('احجز دورك')}</span>
          </div>
        </div>
        <footer className="door-qr-link" dir="ltr">{url.replace(/^https?:\/\//, '')}</footer>
      </div>
    </div>
  );
}

export default function DoorQrPoster({ slug, name }: { slug: string; name: string }) {
  const t = useT();
  const url = doorQrUrl(slug);
  const [result, setResult] = useState<{ url: string; svg: string; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const svg = result?.url === url ? result.svg : '';
  const failed = result?.url === url && result.failed;

  useEffect(() => {
    let current = true;
    // Four-module quiet zone, vector quality and high contrast; never overlay the logo on the QR.
    void QRCode.toString(url, { type: 'svg', margin: 4, width: 600, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#FFFFFF' } })
      .then(value => { if (current) setResult({ url, svg: value, failed: false }); })
      .catch(() => { if (current) setResult({ url, svg: '', failed: true }); });
    return () => { current = false; };
  }, [url, attempt]);
  useEffect(() => {
    const clear = () => delete document.body.dataset.printDoorQr;
    window.addEventListener('afterprint', clear);
    return () => { window.removeEventListener('afterprint', clear); clear(); };
  }, []);
  const print = async () => {
    if (!svg) return;
    await document.fonts.ready;
    const sheet = document.getElementById('print-door-qr');
    if (!sheet) return;
    // Load the official mark before opening the native print dialog, even while the portal is hidden.
    const mark = sheet.querySelector<HTMLImageElement>('.door-qr-brand img');
    if (mark) await mark.decode().catch(() => {});
    document.body.dataset.printDoorQr = 'true';
    try { window.print(); } catch { delete document.body.dataset.printDoorQr; }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="ticket" size={22} />{t('QR على باب المحل')}</h2>
      <div className="door-qr-preview"><Poster name={name} url={url} svg={svg} /></div>
      {failed && <div className="grid gap-1"><p role="alert" className="err">{t('حصلت مشكلة. جرّب تاني.')}</p><button className="btn ghost sm" onClick={() => { setResult(null); setAttempt(n => n + 1); }}>{t('جرّب تاني')}</button></div>}
      <div className="actions two">
        <button type="button" className="btn ghost" disabled={!svg} onClick={() => void print()}><Icon name="print" size={18} />{t('اطبع / احفظ PDF')} · A4</button>
        <a className="btn ghost" href={`https://wa.me/?text=${encodeURIComponent(`احجز دورك في ${name} من غير انتظار: ${url}`)}`} target="_blank" rel="noreferrer"><Icon name="share" size={18} />{t('شارك اللينك')}</a>
      </div>
      {svg && createPortal(<div id="print-door-qr" aria-hidden="true"><Poster name={name} url={url} svg={svg} /></div>, document.body)}
    </section>
  );
}
