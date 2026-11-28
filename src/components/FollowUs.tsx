'use client';
import { SOCIAL } from '@/lib/support';
import { useT } from '@/components/PrefsProvider';
import ContactIconLink from './ContactIconLink';

/** «تابعنا»: احلقلي's Facebook and Instagram pages, at the bottom of the account screens. */
export default function FollowUs() {
  const t = useT();
  if (!SOCIAL.facebook && !SOCIAL.instagram) return null;
  return (
    <section className="card grid gap-2">
      <b>{t('تابعنا')}</b>
      <div className="row flex-wrap">
        {SOCIAL.facebook && <ContactIconLink icon="facebook" href={SOCIAL.facebook} label={t('فيسبوك')} external />}
        {SOCIAL.instagram && <ContactIconLink icon="instagram" href={SOCIAL.instagram} label={t('إنستجرام')} external />}
      </div>
    </section>
  );
}
