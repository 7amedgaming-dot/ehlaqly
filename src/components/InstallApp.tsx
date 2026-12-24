'use client';
import GooglePlayButton from '@/components/GooglePlayButton';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import './install-app.css';
import { sb, sbAvailable } from '@/lib/sb';
import { dropPushDevice, enablePush, savePushDevice } from '@/lib/push';
import { dropNativePush, enableNativePush, nativeApp, nativePush } from '@/lib/native';
import { usePrefs, useT } from '@/lib/prefs-context';
import { isEhlaqlyIos } from '@/lib/ios-app';
import { installKind, lpInstall } from '@/lib/lp';
import { watchVisits } from '@/lib/visits';
import { watchOpen } from '@/lib/open-now';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let deferred: InstallEvent | null = null;
let installedThisVisit = false;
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
  useEffect(() => watchVisits(nativeApp() ? 'app' : isIos() ? 'iphone' : isAndroid() ? 'android' : 'computer'), []);   // V4 3.2
  useEffect(() => watchOpen(), []);   // Admin 4.0 4.2أ
  // V4 3.1: every Google Play / APK link on any page, and an install from the browser, counted without anything about the person
  useEffect(() => {
    if (nativeApp()) return;   // there the store link is for rating the app
    const device = isIos() ? 'iphone' : isAndroid() ? 'android' : 'computer';
    const onClick = (e: MouseEvent) => {
      const kind = e.target instanceof Element ? installKind(e.target.closest('a')?.getAttribute('href')) : null;
      if (kind) lpInstall(kind, device);
    };
    const onAppInstalled = () => lpInstall('pwa_installed', device);
    document.addEventListener('click', onClick);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => { document.removeEventListener('click', onClick); window.removeEventListener('appinstalled', onAppInstalled); };
  }, []);
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); deferred = e as InstallEvent; listeners.forEach((l) => l()); };
    const onInstalled = () => { installedThisVisit = true; deferred = null; listeners.forEach((l) => l()); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);

    // Inside the Android app (Capacitor): Firebase notifications. Android asks by itself once; the phone is saved after sign-in.
    if (nativeApp()) {
      let first = false;
      try { first = localStorage.getItem('ehlaqly:app-asked') !== '1'; localStorage.setItem('ehlaqly:app-asked', '1'); } catch { /* ignore */ }
      if (nativePush()) void enableNativePush(first);
      const nsub = sbAvailable ? sb().auth.onAuthStateChange((ev) => {
        if (ev === 'SIGNED_OUT') return dropNativePush();   // returned: sign-out waits for it, the page may leave right after
        if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') void enableNativePush(false);
      }) : null;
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
    const sub = sbAvailable ? sb().auth.onAuthStateChange((ev) => {
      if (ev === 'SIGNED_OUT') return dropPushDevice();   // returned: sign-out waits for it, the page may leave right after
      if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') void savePushDevice();
    }) : null;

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
export const isIos = () => typeof navigator !== 'undefined' && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
export const isAndroid = () => typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);

/** Opens the browser's own install prompt (Chrome/Edge). False when there is none or the visitor said no: show the menu steps. */
export async function promptPwaInstall(): Promise<boolean> {
  const prompt = deferred;
  if (!prompt) return false;
  deferred = null;
  listeners.forEach(l => l());
  try {
    await prompt.prompt();
    if ((await prompt.userChoice).outcome !== 'accepted') return false;
    installedThisVisit = true;
    listeners.forEach(l => l());
    return true;
  } catch { return false; }
}

/** Google Play first (not on iPhone), then the web shortcut, then the Android APK; never a Windows EXE. */
export default function InstallApp({ compact }: { compact?: boolean }) {
  const { t, prefs: { lang } } = usePrefs();
  const [, setTick] = useState(0);
  const [ready, setReady] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setReady(true);
    const l = () => setTick(n => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  if (!ready || isStandalone() || installedThisVisit || isEhlaqlyIos(navigator.userAgent) || document.referrer.startsWith('android-app://')) return null;
  const ios = isIos(), android = isAndroid();
  const install = async () => {
    if (!deferred) { setShowSteps(v => !v); return; }
    setBusy(true);
    try { if (!await promptPwaInstall()) setShowSteps(true); }
    finally { setBusy(false); }
  };
  const shortcut = ios || android ? t('إضافة للشاشة الرئيسية') : t('تثبيت على الكمبيوتر');
  const steps = showSteps && !deferred && (
    <ol className="ios-steps">
      {ios ? <>
        <li>{t('دوس على زرار المشاركة')}{' '}<Icon name="share" size={16} />{' '}{t('تحت في سفاري.')}</li>
        <li>{t('اختار «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).')}</li>
      </> : android ? <>
        <li>{t('افتح قائمة المتصفح ⋮ في Chrome.')}</li>
        <li>{t('اختار إضافة إلى الشاشة الرئيسية أو تثبيت التطبيق، لو الخيار متاح.')}</li>
      </> : <>
        <li>{t('في Chrome أو Edge: دوس على علامة التثبيت في آخر شريط العنوان، أو من القايمة ⋮ اختار «تثبيت احلقلي».')}</li>
        <li>{t('في Safari على الماك: من «ملف» اختار «إضافة إلى Dock».')}</li>
      </>}
    </ol>
  );
  const play = !ios && <GooglePlayButton lang={lang === 'en' ? 'en' : 'ar'} className="btn sm" testId="install-play" />;
  const apk = !ios && android && <a className="btn sm ghost install-apk" href="/app"><Icon name="phone" size={18}/>{t('حمّل احلقلي APK')} <small>Android</small></a>;
  const button = <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void install()} aria-expanded={deferred ? undefined : showSteps}><Icon name={ios || android ? 'plus' : 'monitor'} size={18}/>{shortcut}</button>;
  return (
    <div className={`install-card${compact ? ' compact' : ''}`}>
      <img src="/icons/icon-192.png" alt="" width={44} height={44} />
      <div className="install-text"><b>{t('نزّل أبليكيشن احلقلي')}</b><span>{t('يفتح أسرع، ويوصلك إشعار لما دورك يقرّب.')}</span></div>
      {play}{button}{apk}{steps}
    </div>
  );
}
