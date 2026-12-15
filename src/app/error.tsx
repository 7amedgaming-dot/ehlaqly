'use client';
import { useT } from '@/lib/prefs-context';
import { useEffect } from 'react';
import Icon from '@/components/Icon';
import Link from 'next/link';
import * as Sentry from '@sentry/nextjs';

/** Arabic error screen when a page crashes; «جرّب تاني» re-renders it. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  useEffect(() => { console.error(error); Sentry.captureException(error); }, [error]);
  return (
    <main id="main" tabIndex={-1} className="dash-inner" style={{ minHeight: '80dvh', display: 'grid', placeContent: 'center', gap: 14, textAlign: 'center', justifyItems: 'center' }}>
      <span className="who-ico"><Icon name="alert" size={40} /></span>
      <h1 className="title big">{t('حصلت مشكلة')}</h1>
      <p className="muted" style={{ margin: 0 }}>{t('متقلقش، بياناتك محفوظة. جرّب تاني، ولو المشكلة فضلت ارجع للرئيسية.')}</p>
      <div className="row" style={{ justifyContent: 'center' }}>
        <button className="btn" style={{ width: 'auto' }} onClick={reset}>{t('جرّب تاني')}</button>
        <Link className="btn ghost" style={{ width: 'auto' }} href="/">{t('الرئيسية')}</Link>
      </div>
    </main>
  );
}
