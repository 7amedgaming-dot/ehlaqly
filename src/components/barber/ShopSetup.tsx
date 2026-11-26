'use client';

import { useState } from 'react';
import Icon from '@/components/Icon';
import { usePrefs } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';
import { SETUP_TASKS, setupProgress, type SetupKey, type SetupStatus } from './shop-setup';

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
    <section className="card grid gap-2">
      <div className="between">
        <h2 className="desk-h">{t('كمّل إعداد محلك')}</h2>
        <button type="button" className="icon-btn" aria-label={t('اقفل قائمة الإعداد')} disabled={busy} onClick={dismiss}><Icon name="x" size={20} /></button>
      </div>
      <p className="muted small">{t('جاهز {done} من {total}', { done: done.toLocaleString(locale), total: total.toLocaleString(locale) })}</p>
      <div className="tool-tabs">
        {SETUP_TASKS.map(({ key, label }) => (
          <button type="button" className="chip" key={key} onClick={() => onOpen(key)}>
            {status[key] && <Icon name="check" size={16} />} {t(label)}
          </button>
        ))}
      </div>
      {error && <p className="err" role="alert">{t('مقدرناش نقفل القائمة. جرّب تاني.')}</p>}
    </section>
  );
}
