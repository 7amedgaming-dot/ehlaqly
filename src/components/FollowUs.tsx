'use client';
import { SOCIAL } from '@/lib/support';
import { useT } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';

/** «تابعنا»: احلقلي's Facebook and Instagram pages, at the bottom of the account screens. */
export default function FollowUs() {
  const t = useT();
  if (!SOCIAL.facebook && !SOCIAL.instagram) return null;
  return (
    <section className="card grid gap-2">
      <b className="row"><Icon name="star" size={20} />{t('تابعنا')}</b>
      <span className="muted small">{t('آخر الأخبار والعروض على صفحاتنا.')}</span>
      <div className="row flex-wrap">
        {SOCIAL.facebook && <a className="btn ghost" style={{ width: 'auto' }} href={SOCIAL.facebook} target="_blank" rel="noreferrer">{t('فيسبوك')}</a>}
        {SOCIAL.instagram && <a className="btn ghost" style={{ width: 'auto' }} href={SOCIAL.instagram} target="_blank" rel="noreferrer">{t('إنستجرام')}</a>}
      </div>
    </section>
  );
}
