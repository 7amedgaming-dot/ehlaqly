'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { SOCIAL } from '@/lib/support';
import { nativeApp } from '@/lib/native';
import { isEhlaqlyIos } from '@/lib/ios-app';
import { useT } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';

/**
 * On the third time the app is opened (once per device), a small sheet asks people to rate احلقلي on
 * Google Play and to follow its Facebook / Instagram pages. A link that isn't set is simply not shown.
 * The Play button shows only inside the Android app. Never on the shop screen, QR pages or admin.
 */
const OPENS_KEY = 'ehlaqly:opens';           // how many times this device opened the app
const COUNTED_KEY = 'ehlaqly:open-counted';  // this open is already counted (sessionStorage)
const DONE_KEY = 'ehlaqly:rate-asked';       // the sheet was shown once; never again
const SHOW_ON = 3;
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.ehlaqly.app';

/** Counts this app open (once) and says whether this is the open to ask on. */
export function shouldAsk(store: { local: Storage; session: Storage }): boolean {
  const { local, session } = store;
  if (!session.getItem(COUNTED_KEY)) {
    session.setItem(COUNTED_KEY, '1');
    local.setItem(OPENS_KEY, String((Number(local.getItem(OPENS_KEY)) || 0) + 1));
  }
  return local.getItem(DONE_KEY) !== '1' && (Number(local.getItem(OPENS_KEY)) || 0) >= SHOW_ON;
}

export default function RatePrompt() {
  const t = useT();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [inApp, setInApp] = useState(false);
  const skip = ['/admin', '/screen/', '/s/', '/r/', '/privacy', '/terms', '/delete-account'].some((p) => path.startsWith(p));

  useEffect(() => {
    if (skip || isEhlaqlyIos(navigator.userAgent)) return;
    let ask = false;
    try { ask = shouldAsk({ local: localStorage, session: sessionStorage }); } catch { return; }
    const app = nativeApp();
    setInApp(app);
    if (!ask || (!app && !SOCIAL.facebook && !SOCIAL.instagram)) return;
    const timer = setTimeout(() => setOpen(true), 6000);   // after the opening animation
    return () => clearTimeout(timer);
  }, [skip]);

  if (!open) return null;
  const done = () => { try { localStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ } setOpen(false); };

  return (
    <div className="sheet-back" onClick={done}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label={t('عاجبك احلقلي؟')} onClick={(e) => e.stopPropagation()}>
        <b className="h3 row"><Icon name="star" size={22} />{t('عاجبك احلقلي؟')}</b>
        <span className="muted">{t('قيّمنا وتابعنا، ده بيساعدنا نكبر ونوصل لحلاقين أكتر جنبك.')}</span>
        {inApp && <a className="btn lg" href={PLAY_URL} target="_blank" rel="noreferrer" onClick={done}><Icon name="star" size={20} />{t('قيّمنا على جوجل بلاي')}</a>}
        {SOCIAL.facebook && <a className="btn ghost lg" href={SOCIAL.facebook} target="_blank" rel="noreferrer" onClick={done}>{t('تابعنا على فيسبوك')}</a>}
        {SOCIAL.instagram && <a className="btn ghost lg" href={SOCIAL.instagram} target="_blank" rel="noreferrer" onClick={done}>{t('تابعنا على إنستجرام')}</a>}
        <button className="btn ghost" onClick={done}>{t('بعدين')}</button>
      </section>
    </div>
  );
}
