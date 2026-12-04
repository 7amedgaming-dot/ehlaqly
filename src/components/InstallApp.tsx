'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { sb, sbAvailable } from '@/lib/sb';
import { enablePush, savePushDevice } from '@/lib/push';
import { enableNativePush, nativeApp, nativePush } from '@/lib/native';
import { useT } from '@/components/PrefsProvider';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();

/** Registers the service worker once and keeps Android's "install" prompt for our own button. */
export function PwaSetup() {
  const t = useT();
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const workers = navigator.serviceWorker;
    let previous = workers.controller;
    const onChange = () => {
      if (!nativeApp() && previous && workers.controller && previous !== workers.controller) setUpdateReady(true);
      previous = workers.controller;
    };
    const registration = workers.register('/sw.js', { updateViaCache: 'none' }).catch(() => null);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void registration.then(r => r?.update()).catch(() => {});
      }
    };
    workers.addEventListener('controllerchange', onChange);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      workers.removeEventListener('controllerchange', onChange);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); deferred = e as InstallEvent; listeners.forEach((l) => l()); };
    const onInstalled = () => { deferred = null; listeners.forEach((l) => l()); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);

    // Inside the Android app (Capacitor): Firebase notifications. Android asks by itself once; the phone is saved after sign-in.
    if (nativeApp()) {
      let first = false;
      try { first = localStorage.getItem('ehlaqly:app-asked') !== '1'; localStorage.setItem('ehlaqly:app-asked', '1'); } catch { /* ignore */ }
      if (nativePush()) void enableNativePush(first);
      const nsub = sbAvailable ? sb().auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') void enableNativePush(false); }) : null;
      return () => {
        window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled);
        nsub?.data.subscription.unsubscribe();
      };
    }

    // Inside the installed app (Android APK / home-screen app): ask for notifications on the first tap, once.
    // Android shows its own «Allow notifications?» question. The device is saved for the account after sign-in.
    const inApp = isStandalone() || document.referrer.startsWith('android-app://') || location.search.includes('source=app');
    let askOnce: (() => void) | null = null;
    try {
      if (inApp && 'Notification' in window && Notification.permission === 'default' && localStorage.getItem('ehlaqly:app-asked') !== '1') {
        askOnce = () => { try { localStorage.setItem('ehlaqly:app-asked', '1'); } catch { /* ignore */ } void enablePush(); };
        window.addEventListener('pointerup', askOnce, { once: true });
      }
    } catch { /* storage blocked */ }
    const sub = sbAvailable ? sb().auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') void savePushDevice(); }) : null;

    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled);
      if (askOnce) window.removeEventListener('pointerup', askOnce);
      sub?.data.subscription.unsubscribe();
    };
  }, []);
  if (!updateReady) return null;
  return (
    <div className="note row pwa-update" role="status">
      <span>{t('فيه نسخة جديدة من احلقلي.')}</span>
      <button type="button" className="btn sm ghost" onClick={() => location.reload()}>{t('حدّث دلوقتي')}</button>
    </div>
  );
}

const isStandalone = () =>
  typeof window !== 'undefined' && (nativeApp() || window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

/**
 * "Install the app" card. Android/Chrome: one tap opens the system install prompt.
 * iPhone: Apple has no prompt, so it shows the two steps (Share → Add to Home Screen).
 * Hidden when the app is already installed, or when the browser cannot install it.
 */
export default function InstallApp({ compact }: { compact?: boolean }) {
  const t = useT();
  const [, setTick] = useState(0);
  const [ready, setReady] = useState(false);
  const [showIos, setShowIos] = useState(false);
  useEffect(() => {
    setReady(true);
    const l = () => setTick((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  if (!ready || isStandalone()) return null;
  const ios = isIos();
  if (!deferred && !ios) return null;

  const install = async () => {
    if (ios) { setShowIos((v) => !v); return; }
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice.catch(() => null);
    deferred = null;
    setTick((n) => n + 1);
  };

  return (
    <div className={`install-card${compact ? ' compact' : ''}`}>
      <img src="/icons/icon-192.png" alt="" width={44} height={44} />
      <div className="install-text">
        <b>{t('نزّل أبليكيشن احلقلي')}</b>
        <span>{t('يفتح أسرع، ويوصلك إشعار لما دورك يقرّب.')}</span>
      </div>
      <button className="btn sm" onClick={install} aria-expanded={ios ? showIos : undefined}>{t('نزّله')}</button>
      {ios && showIos && (
        <ol className="ios-steps">
          <li>{t('دوس على زرار المشاركة')}{' '}<Icon name="share" size={16} />{' '}{t('تحت في سفاري.')}</li>
          <li>{t('اختار «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).')}</li>
        </ol>
      )}
    </div>
  );
}
