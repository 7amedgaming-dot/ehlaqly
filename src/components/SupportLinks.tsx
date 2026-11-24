'use client';
import { SUPPORT, hasSupport } from '@/lib/support';
import { useT } from '@/components/PrefsProvider';

/** How to reach احلقلي support. Shows nothing made up while the contacts are not set. */
export default function SupportLinks() {
  const t = useT();
  if (!hasSupport) return <p className="note warn"><span>{t('وسيلة التواصل مع الدعم هتتضاف قريب.')}</span></p>;
  return (
    <div className="row flex-wrap">
      {SUPPORT.whatsapp && <a className="btn" style={{ width: 'auto' }} href={`https://wa.me/${SUPPORT.whatsapp}`} target="_blank" rel="noreferrer">{t('كلمنا على واتساب')}</a>}
      {SUPPORT.email && <a className="btn ghost" style={{ width: 'auto' }} href={`mailto:${SUPPORT.email}`}>{t('ابعتلنا إيميل')}</a>}
    </div>
  );
}
