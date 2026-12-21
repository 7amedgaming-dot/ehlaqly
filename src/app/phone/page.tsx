'use client';
import { useEffect, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { safeInternalPath } from '@/lib/auth';
import { PHONE_FRAME, writeView } from '@/lib/prefs';

/**
 * «طريقة العرض: موبايل» on a computer: the app inside a phone-sized frame, so every phone layout
 * (media queries included) shows as it does on a real phone. «عرض الكمبيوتر» goes back to the full page.
 */
export default function PhoneView() {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const u = safeInternalPath(new URLSearchParams(window.location.search).get('u'));
    setSrc(u && !u.startsWith(PHONE_FRAME) ? u : '/');
  }, []);

  // the page the frame shows now (same origin), so «عرض الكمبيوتر» opens that page
  const here = () => {
    try { const l = frame.current?.contentWindow?.location; if (l) return safeInternalPath(l.pathname + l.search + l.hash) ?? '/'; } catch { /* not loaded yet */ }
    return src ?? '/';
  };
  const desktop = () => { writeView('desktop'); window.location.assign(here()); };

  return (
    <div className="phone-view">
      <div className="phone-view-bar">
        <span className="row"><Icon name="phone" size={18} />{t('عرض الموبايل')}</span>
        <button type="button" className="btn sm ghost" style={{ width: 'auto' }} onClick={desktop}>{t('عرض الكمبيوتر')}</button>
      </div>
      {src && <iframe ref={frame} className="phone-view-frame" src={src} title={t('احلقلي')} allow="geolocation" />}
    </div>
  );
}
