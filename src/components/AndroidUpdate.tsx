'use client';
import { useEffect, useState } from 'react';
import { androidUpdateDue, readSnooze, snoozed, snoozeUpdate } from '@/lib/android-update';
import { isEhlaqlyIos } from '@/lib/ios-app';
import { nativeAppInfo } from '@/lib/native';
import { useT } from '@/lib/prefs-context';
import { PLAY_URL } from '@/lib/support';

/** Inside an old Android app: «فيه نسخة جديدة» with the Google Play link. Never blocks the page. */
export default function AndroidUpdate() {
  const t = useT();
  const [due, setDue] = useState(false);
  useEffect(() => {
    if (isEhlaqlyIos(navigator.userAgent)) return;   // the iPhone app has the same id and its own numbers
    let live = true;
    void nativeAppInfo().then((info) => { if (live) setDue(androidUpdateDue(info) && !snoozed(readSnooze(), Date.now())); });
    return () => { live = false; };
  }, []);
  if (!due) return null;
  return (
    <div className="note row pwa-update" role="status" data-testid="android-update">
      <span>{t('فيه نسخة جديدة من تطبيق احلقلي على Google Play.')}</span>
      <span className="row gap-2">
        <a className="btn sm" href={PLAY_URL} target="_blank" rel="noopener noreferrer">{t('حدّث دلوقتي')}</a>
        <button type="button" className="btn sm ghost" onClick={() => { snoozeUpdate(); setDue(false); }}>{t('مش دلوقتي')}</button>
      </span>
    </div>
  );
}
