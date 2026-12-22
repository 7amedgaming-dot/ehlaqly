'use client';
import { appFont } from './font';
import { useT } from '@/lib/prefs-context';
import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';

/** Last-resort screen when the whole app fails to load (outside the normal layout). */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  const t = useT();
  useEffect(() => { Sentry.captureException(error); }, [error]);
  return (
    <html lang="ar" dir="rtl">
      <body className={appFont.className} style={{ margin: 0, minHeight: '100dvh', display: 'grid', placeContent: 'center', gap: 14, textAlign: 'center', fontSynthesis: 'none', background: '#EAF1FD', color: '#0C203F', padding: 16 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>{t('حصلت مشكلة في احلقلي')}</h1>
        <p style={{ margin: 0, color: '#42566F' }}>{t('جرّب تاني بعد شوية.')}</p>
        <button onClick={reset} style={{ justifySelf: 'center', border: 0, borderRadius: 12, padding: '12px 22px', background: '#0B5BD3', color: '#fff', fontSize: 16, fontFamily: 'inherit', fontWeight: 700 }}>{t('جرّب تاني')}</button>
      </body>
    </html>
  );
}
