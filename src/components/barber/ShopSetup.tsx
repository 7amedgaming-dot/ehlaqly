'use client';

import { useState } from 'react';
import styles from './ShopSetup.module.css';
import Icon from '@/components/Icon';
import { usePrefs } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import { SETUP_TASKS, setupProgress, type SetupKey, type SetupStatus } from './shop-setup';

const TASK_ICONS: Record<SetupKey, string> = { photos: 'camera', services: 'scissors', hours: 'clock', team: 'users', profile: 'user' };

export default function ShopSetup({ shop, status, onOpen, onChange }: {
  shop: string; status: SetupStatus | null; onOpen: (key: SetupKey) => void; onChange: () => void;
}) {
  const { t, prefs } = usePrefs();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!status) return null;
  const { done, total, visible } = setupProgress(status);
  if (!visible) return null;

  const dismiss = async () => {
    setError(false);
    setBusy(true);
    try {
      await call('shop_setup_dismiss', { p_shop: shop });
      onChange();
    } catch { setError(true); }
    finally { setBusy(false); }
  };
  const locale = prefs.lang === 'ar' ? 'ar-EG' : 'en';
  return (
    <section className={`card grid gap-3 ${styles.section}`} aria-labelledby="shop-setup-title">
      <div className="between">
        <h2 id="shop-setup-title" className="h3">{t('كمّل إعداد محلك')}</h2>
        <button type="button" className="icon-btn" aria-label={t('اقفل قائمة الإعداد')} disabled={busy} onClick={dismiss}><Icon name="x" size={20} /></button>
      </div>
      <div className={styles.progressRow}>
        <p id="shop-setup-progress" className={styles.progressText}>{t('جاهز {done} من {total}', { done: done.toLocaleString(locale), total: total.toLocaleString(locale) })}</p>
        <progress className={styles.progress} value={done} max={total} aria-labelledby="shop-setup-progress" />
      </div>
      <div className={styles.tiles}>
        {SETUP_TASKS.map(({ key, label }) => {
          const lead = key === 'photos' && !status.photos;   // most shops have no photo: until there is one, it is the big first step
          return (
            <button type="button" className={`${styles.tile} ${status[key] ? styles.complete : styles.pending} ${lead ? styles.lead : ''}`} key={key} onClick={() => onOpen(key)} data-setup-state={status[key] ? 'complete' : 'pending'}>
              <span className={styles.icon}><Icon name={TASK_ICONS[key]} size={lead ? 40 : 30} /></span>
              <span className={styles.label}>{t(label)}</span>
              {lead && <span className={styles.why}>{t('الزبون بيشوف صورة المحل قبل ما يحجز. ابدأ بصورة واحدة واضحة.')}</span>}
              <span className={styles.state}><Icon name={status[key] ? 'check' : 'plus'} size={16} />{status[key] ? t('الإعداد مكتمل') : lead ? t('ضيف صورة') : t('كمّل الخطوة')}</span>
            </button>
          );
        })}
      </div>
      {error && <p className="err" role="alert">{t('مقدرناش نقفل القائمة. جرّب تاني.')}</p>}
    </section>
  );
}
