/**
 * Inside the احلقلي Android app (Capacitor shell that loads this site), the app injects
 * `window.Capacitor`. There, notifications come through Firebase (FCM) instead of Web Push:
 * the device token is saved in `push_tokens`, and /api/push/flush sends to it.
 */
import { hasSession, sb, sbAvailable } from './sb';

type Listener = { remove: () => Promise<void> };
type PushPlugin = {
  checkPermissions: () => Promise<{ receive: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' }>;
  requestPermissions: () => Promise<{ receive: string }>;
  register: () => Promise<void>;
  unregister: () => Promise<void>;
  addListener: (ev: string, cb: (x: { value?: string; notification?: { data?: { url?: string } } }) => void) => Promise<Listener>;
};
type AppPlugin = {
  getInfo?: () => Promise<{ version: string; id?: string; build?: string }>;
  getLaunchUrl?: () => Promise<{ url?: string } | undefined>;
  addListener: (ev: 'appUrlOpen', cb: (x: { url: string }) => void) => Promise<Listener>;
};
type Cap = { isNativePlatform?: () => boolean; Plugins?: { PushNotifications?: PushPlugin; App?: AppPlugin } };

const cap = (): Cap | null => (typeof window === 'undefined' ? null : ((window as unknown as { Capacitor?: Cap }).Capacitor ?? null));

/** True inside the Android app. */
export const nativeApp = () => !!cap()?.isNativePlatform?.();

export async function nativeAppInfo() {
  if (!nativeApp()) return null;
  try { return await cap()?.Plugins?.App?.getInfo?.() ?? null; }
  catch { return null; }
}
// Only when the app was built with Firebase (CI adds «EhlaqlyFCM» to the user agent); without it register() would crash.
const plugin = () => (nativeApp() && navigator.userAgent.includes('EhlaqlyFCM') ? cap()?.Plugins?.PushNotifications ?? null : null);
export const nativePush = () => !!plugin();

let wired = false;
/** Listens once: saves the device token for the signed-in account, and opens the right page on tap. */
function wire(p: PushPlugin) {
  if (wired) return;
  wired = true;
  void p.addListener('registration', async (t) => {
    if (!t.value || !sbAvailable || !(await hasSession())) return;
    const { data } = await sb().auth.getUser();
    if (!data.user) return;
    await sb().from('push_tokens').upsert({ token: t.value, user_id: data.user.id, platform: 'android', updated_at: new Date().toISOString() });
  });
  void p.addListener('pushNotificationActionPerformed', (a) => {
    const url = a.notification?.data?.url;
    if (url && url.startsWith('/')) location.href = url;
  });
}

/** 'granted' | 'denied' | 'default' in the browser's words. */
export async function nativePermission(): Promise<NotificationPermission> {
  const p = plugin();
  if (!p) return 'denied';
  const r = (await p.checkPermissions()).receive;
  return r === 'granted' ? 'granted' : r === 'denied' ? 'denied' : 'default';
}

/** Asks (if needed) and registers this phone. Fails quietly when Firebase is not set up in the app yet. */
export async function enableNativePush(ask = true): Promise<NotificationPermission> {
  const p = plugin();
  if (!p) return 'denied';
  try {
    let r: string = (await p.checkPermissions()).receive;
    if (r !== 'granted' && ask) r = (await p.requestPermissions()).receive;
    if (r !== 'granted') return r === 'denied' ? 'denied' : 'default';
    wire(p);
    await p.register();
    return 'granted';
  } catch { return 'default'; }
}

/** After signing out: this phone's Firebase token is deleted, so the account's notifications stop here. */
export async function dropNativePush() {
  await plugin()?.unregister().catch(() => {});
}

/**
 * Links back into the app. Google sign-in leaves the app for the browser; when it comes back
 * (https://ehlaqly.com/auth/callback#…), Android opens the app with that link, but the app shows its
 * start page and the sign-in never finishes. Here the app opens the link it was given instead, on a
 * cold start (launch URL) and while running (appUrlOpen). Only احلقلي's own pages.
 */
export function wireAppLinks(): () => void {
  const app = nativeApp() ? cap()?.Plugins?.App : null;
  if (!app) return () => {};
  const open = (raw?: string) => {
    if (!raw) return;
    try {
      const u = new URL(raw);
      if (u.protocol !== 'https:' || !/^(www.)?ehlaqly.com$/.test(u.hostname)) return;
      const target = u.pathname + u.search + u.hash;
      if (target === location.pathname + location.search + location.hash) return;
      if (u.pathname === '/' && !u.hash && u.searchParams.get('source') === 'android') return;   // the normal start page
      location.assign(target);
    } catch { /* not a URL */ }
  };
  // the launch URL stays the same for the whole app run: open it once, never again after the page moves on
  void app.getLaunchUrl?.().then((r) => {
    const url = r?.url;
    try { if (!url || sessionStorage.getItem('ehlaqly:launch-url') === url) return; sessionStorage.setItem('ehlaqly:launch-url', url); } catch { return; }
    open(url);
  }).catch(() => {});
  const sub = app.addListener('appUrlOpen', (e) => open(e.url));
  return () => { void sub.then((l) => l.remove()).catch(() => {}); };
}
