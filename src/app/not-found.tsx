'use client';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';

/** 404: a wrong or old link, in the person's language. */
export default function NotFound() {
  const t = useT();
  return (
    <main id="main" tabIndex={-1} className="dash-inner" style={{ minHeight: '80dvh', display: 'grid', placeContent: 'center', gap: 14, textAlign: 'center', justifyItems: 'center' }}>
      <span className="who-ico"><Icon name="search" size={40} /></span>
      <h1 className="title big">{t('الصفحة دي مش موجودة')}</h1>
      <p className="muted" style={{ margin: 0 }}>{t('ممكن اللينك قديم أو فيه حرف غلط.')}</p>
      <Link className="btn lg" href="/" style={{ width: 'auto' }}><Icon name="home" size={20} />{t('الصفحة الرئيسية')}</Link>
    </main>
  );
}
