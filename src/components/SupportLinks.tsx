'use client';
import { SUPPORT, hasSupport } from '@/lib/support';
import { useT } from '@/components/PrefsProvider';
import ContactIconLink from './ContactIconLink';

/** How to reach احلقلي support. Shows nothing made up while the contacts are not set. */
export default function SupportLinks() {
  const t = useT();
  if (!hasSupport) return <p className="note warn"><span>{t('وسيلة التواصل مع الدعم هتتضاف قريب.')}</span></p>;
  return (
    <div className="row flex-wrap">
      {SUPPORT.whatsapp && <ContactIconLink icon="whatsapp" href={`https://wa.me/${SUPPORT.whatsapp}`} label={t('كلمنا واتساب')} external />}
      {SUPPORT.email && <ContactIconLink icon="mail" href={`mailto:${SUPPORT.email}`} label={t('ابعتلنا إيميل')} />}
    </div>
  );
}
