'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { hasSession, sbAvailable } from '@/lib/sb';
import { enablePush as enableWebPush, permission, savePushDevice } from '@/lib/push';
import { enableNativePush, nativePermission, nativePush } from '@/lib/native';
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
  const [hidden, setHidden] = useState(false);
  // «اقفل» is remembered on this device for this permission state; a new state shows the card again
  const DISMISS = 'ehlaqly:notify-dismissed';
  const dismiss = () => { try { localStorage.setItem(DISMISS, perm); } catch { /* ignore */ } setHidden(true); };
  useEffect(() => {
    try { if (perm !== 'none' && localStorage.getItem(DISMISS) === perm) setHidden(true); } catch { /* ignore */ }
  }, [perm]);

  useEffect(() => {
    if (nativePush()) {
      void hasSession().then(async (yes) => {
        setSigned(yes);
        if (!yes) return;
        const p = await nativePermission();
        setPerm(p);
        if (p === 'granted') void enableNativePush(false);   // keeps this phone's token fresh
      });
      return;
    }
    const p = permission();
    setPerm(p);
    if (!sbAvailable) return;
    void hasSession().then((yes) => {
      setSigned(yes);
      if (!yes) return;
      if (p === 'granted') { void savePushDevice(); return; }
      if (p !== 'default') return;
      let asked = false;
      try { asked = sessionStorage.getItem('ehlaqly:asked-notify') === '1'; } catch { /* ignore */ }
      if (asked) return;
      // the browser lets a page ask only after the person taps
      const once = () => {
        try { sessionStorage.setItem('ehlaqly:asked-notify', '1'); } catch { /* ignore */ }
        void enablePush().then(setPerm);
      };
      window.addEventListener('pointerup', once, { once: true });
      return () => window.removeEventListener('pointerup', once);
    });
  }, []);

  if (!signed || hidden || perm === 'granted' || perm === 'none') return null;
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
      <button className="icon-btn" aria-label={t('اقفل')} onClick={dismiss}><Icon name="x" size={18} /></button>
    </div>
  );
}
