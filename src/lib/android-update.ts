/**
 * The Android app shows the live site, so most changes reach it by themselves. A new app from Google Play is needed only
 * when the shell itself changes (android-app/). This is the build people can really get from Google Play, not the last one
 * built: raise it only after the new version shows on the store page, or the button opens a page with nothing to update.
 */
export const ANDROID_PLAY_BUILD = 110;
const APP_ID = 'com.ehlaqly.app';   // the test app is com.ehlaqly.app.dev and never comes from Google Play

const SNOOZE_KEY = 'ehlaqly:android-update-later';
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

export type AppInfo = { id?: string; build?: string };

/** Is this installed app older than the one on Google Play? Unknown numbers never ask. */
export function androidUpdateDue(info: AppInfo | null, latest = ANDROID_PLAY_BUILD): boolean {
  const build = Number(info?.build);
  return info?.id === APP_ID && Number.isInteger(build) && build > 0 && build < latest;
}

/** «مش دلوقتي» hides it for 3 days, and only for this version: a newer one asks again. */
export function snoozed(saved: string | null, now: number, latest = ANDROID_PLAY_BUILD): boolean {
  const [build, at] = (saved ?? '').split(':').map(Number);
  return build === latest && at <= now && now - at < SNOOZE_MS;
}

export function readSnooze(): string | null {
  try { return localStorage.getItem(SNOOZE_KEY); } catch { return null; }
}

export function snoozeUpdate() {
  try { localStorage.setItem(SNOOZE_KEY, `${ANDROID_PLAY_BUILD}:${Date.now()}`); } catch { /* storage blocked: hidden for this visit */ }
}
