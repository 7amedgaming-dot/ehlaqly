'use client';
import { useSupport } from '@/lib/support-live';
import { useT } from '@/components/PrefsProvider';
import ContactIconLink from './ContactIconLink';

/** How to reach احلقلي support (set by the admin). Shows nothing made up while the contacts are not set. */
export default function SupportLinks() {
  const t = useT();
  const s = useSupport();
  if (!s.whatsapp && !s.email) return <p className="note warn"><span>{t('وسيلة التواصل مع الدعم هتتضاف قريب.')}</span></p>;
  return (
    <div className="row flex-wrap">
      {s.whatsapp && <ContactIconLink icon="whatsapp" href={`https://wa.me/${s.whatsapp}`} label={t('كلمنا واتساب')} external />}
      {s.email && <ContactIconLink icon="mail" href={`mailto:${s.email}`} label={t('ابعتلنا إيميل')} />}
    </div>
  );
}

/** The support links in the website footer (plain text links). */
export function SupportFooterLinks() {
  const t = useT();
  const s = useSupport();
  return (
    <>
      {s.whatsapp && <a href={`https://wa.me/${s.whatsapp}`} target="_blank" rel="noreferrer">{t('الدعم على واتساب')}</a>}
      {s.email && <a href={`mailto:${s.email}`}>{s.email}</a>}
    </>
  );
}
