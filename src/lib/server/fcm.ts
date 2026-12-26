import 'server-only';
/**
 * Firebase Cloud Messaging (HTTP v1) for the Android app. Server only.
 * Setting: FIREBASE_SERVICE_ACCOUNT = the service-account JSON from Firebase (Project settings ←
 * Service accounts ← Generate new private key). Off when it is missing.
 */
import crypto from 'node:crypto';

/** push_claim hands unfinished rows out again after 50 seconds, so one push request must end well before that. */
export const PUSH_TIMEOUT_MS = 10_000;

type Account = { project_id: string; client_email: string; private_key: string };
let token: { value: string; until: number } | null = null;

let badAccountLogged = false;
function account(): Account | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const a = JSON.parse(raw) as Account;
    if (a.project_id && a.client_email && a.private_key) return a;
  } catch { /* logged below */ }
  if (!badAccountLogged) { badAccountLogged = true; console.error('fcm: FIREBASE_SERVICE_ACCOUNT is not a valid service-account JSON'); }
  return null;
}

export const fcmOn = () => !!account();

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** Short-lived Google access token from the service account (cached ~50 minutes). */
async function accessToken(a: Account) {
  if (token && token.until > Date.now()) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: a.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = b64url(crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(a.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  });
  const j = (await r.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new Error(`fcm auth: status ${r.status}`);
  token = { value: j.access_token, until: Date.now() + Math.min(j.expires_in ?? 3600, 3000) * 1000 };
  return token.value;
}

/** Sends one message. Returns 'ok', 'gone' (token no longer valid: delete it) or 'fail'. */
export async function fcmSend(device: string, m: { title: string; body: string; url: string; tag: string; high: boolean }): Promise<'ok' | 'gone' | 'fail'> {
  const a = account();
  if (!a) return 'fail';
  try {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken(a)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: {
        token: device,
        notification: { title: m.title, body: m.body },
        data: { url: m.url },
        android: { priority: m.high ? 'HIGH' : 'NORMAL', ttl: '3600s', notification: { tag: m.tag, color: '#0B5BD3' } },
      } }),
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
    if (r.ok) return 'ok';
    if (r.status === 404) return 'gone';   // 404 UNREGISTERED: the app was removed or the token changed
    console.error(`fcm: send failed with status ${r.status}`);
    return 'fail';
  } catch (e) { console.error(`fcm: send failed: ${(e as Error).message}`); return 'fail'; }
}
