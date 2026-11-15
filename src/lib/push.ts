/**
 * Notifications on the phone, even when احلقلي is closed (Web Push through the service worker).
 * Asks for permission, saves this device for the signed-in account, and nudges the server to send.
 */
import { call, hasSession, sbAvailable } from './sb';

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

export const pushSupported = () =>
  typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window && !!KEY;

export function permission(): NotificationPermission | 'none' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'none';
  return Notification.permission;
}

function keyBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  return navigator.serviceWorker.register('/sw.js');
}

/** Saves this device for notifications (permission must already be granted). */
export async function savePushDevice() {
  if (!pushSupported() || Notification.permission !== 'granted' || !sbAvailable || !(await hasSession())) return false;
  try {
    const reg = await registration();
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription())
      ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY!) }));
    const j = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) return false;
    await call('push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    return true;
  } catch { return false; }
}

/** Asks the person to allow notifications, then saves the device. */
export async function enablePush(): Promise<NotificationPermission | 'none'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'none';
  let p = Notification.permission;
  if (p === 'default') p = await Notification.requestPermission();
  if (p === 'granted') await savePushDevice();
  return p;
}

/** Tells the server to send waiting notifications now (fire and forget). */
export function flushPush() {
  try { void fetch('/api/push/flush', { method: 'POST', keepalive: true }).catch(() => {}); } catch { /* ignore */ }
}
