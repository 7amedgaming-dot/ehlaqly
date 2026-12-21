'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import GooglePlayButton from '@/components/GooglePlayButton';
import { nativeApp } from '@/lib/native';
import { isEhlaqlyIos } from '@/lib/ios-app';
import { usePrefs, useT } from '@/lib/prefs-context';

const OFF_KEY = 'ehlaqly:play-banner-off';   // «اقفل» pressed on this device: never again

/** Everyone signed in except: inside the احلقلي apps, on iPhone/iPad (no Google Play), and after «اقفل» on this device.
 *  A computer visitor can still send the app to their Android phone from the Play page. */
export function shouldShowPlayBanner(ua: string, inApp: boolean, off: string | null): boolean {
  return !inApp && !isEhlaqlyIos(ua) && !/iphone|ipad|ipod/i.test(ua) && off !== '1';
}

/** «نزّل احلقلي من Google Play»: a card for signed-in customers (/account) and barbers (desk home). */
export default function PlayBanner() {
  const t = useT();
  const { prefs } = usePrefs();
  const [show, setShow] = useState(false);
  useEffect(() => {
    let off: string | null = null;
    try { off = localStorage.getItem(OFF_KEY); } catch { /* private mode: show it */ }
    setShow(shouldShowPlayBanner(navigator.userAgent, nativeApp(), off));
  }, []);
  if (!show) return null;
  const close = () => {
    try { localStorage.setItem(OFF_KEY, '1'); } catch { /* still hide it for now */ }
    setShow(false);
  };
  return (
    <section className="card play-banner" data-testid="play-banner" aria-label={t('احلقلي على Google Play')}>
      <div className="between">
        <b>{t('احلقلي على Google Play')}</b>
        <button type="button" className="icon-btn" aria-label={t('اقفل')} onClick={close}><Icon name="x" size={20} /></button>
      </div>
      <p className="small muted">{t('نزّل التطبيق من Google Play: بيفتح بضغطة، وتوصلك الإشعارات أسرع، وبيتحدّث لوحده.')}</p>
      <GooglePlayButton lang={prefs.lang === 'en' ? 'en' : 'ar'} />
    </section>
  );
}
