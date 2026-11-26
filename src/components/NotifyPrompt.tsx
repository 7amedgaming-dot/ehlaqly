'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { hasSession, sbAvailable } from '@/lib/sb';
import { enablePush as enableWebPush, permission, savePushDevice } from '@/lib/push';
import { enableNativePush, nativePermission, nativePush } from '@/lib/native';
import { readNotifyDismissal, writeNotifyDismissal } from '@/lib/prefs';
import { useT } from '@/components/PrefsProvider';

// In the Android app notifications go through Firebase; in the browser through Web Push.
const enablePush = (): Promise<NotificationPermission | 'none'> => (nativePush() ? enableNativePush(true) : enableWebPush());

/**
 * Asks for notification access. Signed-in people see a card; the browser's own question comes up
 * the first time they tap anywhere (browsers only allow it after a tap). Once allowed, this device
 * is saved so notifications arrive even when احلقلي is closed.
 */
export default function NotifyPrompt({ text: given }: { text?: string }) {
  const t = useT();
  const text = given ?? t('شغّل الإشعارات عشان يوصلك تأكيد الحجز وتذكير الميعاد ودورك لما يقرّب.');
  const [perm, setPerm] = useState<string>('none');
  const [signed, setSigned] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    if (!sbAvailable) return;
    let live = true;
    let stopWatching = () => {};
    let stopAsking = () => {};
    const native = nativePush();
    const update = (next: string) => {
      if (!live) return;
      const saved = readNotifyDismissal();
      if (saved !== null && saved !== next) writeNotifyDismissal(null);
      setDismissed(saved === next ? saved : null);
      setPerm(next);
    };
    const refresh = () => {
      if (native) void nativePermission().then(update).catch(() => {});
      else update(permission());
    };

    void hasSession().then(async (yes) => {
      if (!yes || !live) return;
      setSigned(true);
      const p = native ? await nativePermission() : permission();
      if (!live) return;
      update(p);
      if (p === 'granted') {
        if (native) void enableNativePush(false);
        else void savePushDevice();
      }
      window.addEventListener('focus', refresh);
      stopWatching = () => window.removeEventListener('focus', refresh);

      if (native || p !== 'default' || readNotifyDismissal() === p) return;
      let asked = false;
      try { asked = sessionStorage.getItem('ehlaqly:asked-notify') === '1'; } catch { /* storage unavailable */ }
      if (asked) return;
      const once = (event: PointerEvent) => {
        if (event.target instanceof Element && event.target.closest('.notify-card')) return;
        stopAsking();
        if (readNotifyDismissal() === 'default') return;
        try { sessionStorage.setItem('ehlaqly:asked-notify', '1'); } catch { /* storage unavailable */ }
        void enablePush().then(update);
      };
      window.addEventListener('pointerup', once);
      stopAsking = () => window.removeEventListener('pointerup', once);
    }).catch(() => {});
    return () => { live = false; stopWatching(); stopAsking(); };
  }, []);

  const dismiss = () => {
    writeNotifyDismissal(perm);
    setDismissed(perm);
  };

  if (!signed || dismissed === perm || perm === 'granted' || perm === 'none') return null;
  if (perm === 'denied') {
    return (
      <div className="notify-card off" role="status">
        <Icon name="bell" size={22} />
        <span className="flex-1 small">{nativePush() ? t('الإشعارات مقفولة. افتحها من إعدادات الموبايل ← التطبيقات ← احلقلي ← الإشعارات.') : t('الإشعارات مقفولة. افتحها من إعدادات المتصفح ← الموقع ← الإشعارات ← سماح.')}</span>
        <button className="icon-btn" aria-label={t('اقفل')} onClick={dismiss}><Icon name="x" size={18} /></button>
      </div>
    );
  }
  return (
    <div className="notify-card" role="region" aria-label={t('الإشعارات')}>
      <span className="notify-ico"><Icon name="bell" size={24} /></span>
      <span className="flex-1 small">{text}</span>
      <button className="btn sm" onClick={() => enablePush().then(setPerm)}>{t('شغّل')}</button>
      <button type="button" className="icon-btn" aria-label={t('اقفل')} onClick={dismiss}><Icon name="x" size={18} /></button>
    </div>
  );
}
