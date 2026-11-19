/**
 * Supabase client for everything that uses the real database: real shops, booking requests, the
 * barber's requests screen and the admin panel. Only the public key is ever used in the browser.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { phoneLogin } from './phone';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
/** The real database is reachable (URL and public key set). */
export const sbAvailable = Boolean(url && key);

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient {
  if (!url || !key) throw new Error('قاعدة البيانات مش متوصلة.');
  client ??= createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'ehlaqly-auth' } });
  return client;
}

/** Calls a database function and turns its Arabic error into an Error the screen can show. */
export async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb().rpc(fn, args);
  if (error) throw new Error(error.message || 'حصلت مشكلة. جرّب تاني.');
  return data as T;
}

/** The signed-in account's role, read from the database (never from the browser). */
export async function whoami() {
  const { data } = await sb().auth.getSession();
  if (!data.session) return null;
  return call<{ id: string; role: string | null; is_admin: boolean }>('whoami');
}

/** Is someone signed in on this device with a real database account? */
export async function hasSession() {
  const { data } = await sb().auth.getSession();
  return !!data.session;
}

export type Role = 'customer' | 'barber';
type ApiErr = Error & { exists?: boolean; code?: boolean };

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as T & { error?: string; exists?: boolean; code?: boolean };
  if (!res.ok || j.error) {
    const e = new Error(j.error || 'مقدرناش نكمل دلوقتي. جرّب تاني.') as ApiErr;
    e.exists = j.exists; e.code = j.code;
    throw e;
  }
  return j;
}
async function applySession(s: { access_token?: string; refresh_token?: string }) {
  if (!s.access_token || !s.refresh_token) throw new Error('مقدرناش نكمل دلوقتي. جرّب تاني.');
  const { error } = await sb().auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
  if (error) throw new Error('مقدرناش نكمل دلوقتي. جرّب تاني.');
}

/** Sends a 6-digit code on WhatsApp. `otp: false` = codes aren't connected yet (sign-up goes on without one). */
export const sendCode = (phone: string, purpose: 'signup' | 'reset') =>
  post<{ otp: boolean; sent?: boolean; devCode?: string }>('/api/otp/send', { phone, purpose });

/** Phone check by WhatsApp message: the page opens `link` and waits for checkStatus(id). */
export const startCheck = (phone: string, purpose: 'signup' | 'reset') =>
  post<{ id: string; code: string; number: string; link: string }>('/api/verify/start', { phone, purpose });
export async function checkStatus(id: string) {
  const r = await fetch(`/api/verify/status?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
  return (await r.json().catch(() => ({}))) as { verified?: boolean; expired?: boolean };
}

/** New account: name + phone (international) + password (+ the WhatsApp code or check), then this device is signed in. */
export async function signUpPhone(a: { name: string; phone: string; password: string; role: Role; code?: string; verify?: string }) {
  await applySession(await post<{ access_token?: string; refresh_token?: string }>('/api/account', a));
}

/** «نسيت كلمة السر»: code + new password, then signed in. */
export async function resetPassword(phone: string, code: string, password: string, verify?: string) {
  const s = await post<{ access_token?: string; refresh_token?: string }>('/api/password/reset', { phone, code, password, verify });
  if (s.access_token) await applySession(s);
}

/** Sign in with phone (international) + password. */
export async function signInPhone(phone: string, password: string) {
  const { error } = await sb().auth.signInWithPassword({ email: phoneLogin(phone), password });
  if (error) throw new Error(error.status === 400 ? 'الرقم أو كلمة السر مش مظبوطين.' : 'مقدرناش ندخلك دلوقتي. جرّب تاني.');
}

export type Social = 'google' | 'apple' | 'facebook';
/** Which social sign-ins are switched on in Supabase right now. */
export async function socialProviders(): Promise<Record<Social, boolean>> {
  const off = { google: false, apple: false, facebook: false };
  if (!url || !key) return off;
  try {
    const r = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
    const j = (await r.json()) as { external?: Record<string, boolean> };
    return { google: !!j.external?.google, apple: !!j.external?.apple, facebook: !!j.external?.facebook };
  } catch { return off; }
}

/** Social sign-in. Comes back to /auth/callback, which sends the person on to `next`. */
export async function signInSocial(provider: Social, role: Role, next: string) {
  try { localStorage.setItem('ehlaqly:intent', JSON.stringify({ role, next })); } catch { /* ignore */ }
  const { error } = await sb().auth.signInWithOAuth({ provider, options: { redirectTo: `${location.origin}/auth/callback` } });
  if (error) throw new Error('الدخول ده مش متاح دلوقتي.');
}

/** Link a social identity to the currently signed-in phone/password account. */
export async function linkSocial(provider: 'google' | 'facebook', role: Role, next: string) {
  try { localStorage.setItem('ehlaqly:intent', JSON.stringify({ kind: 'link', provider, role, next })); } catch { /* ignore */ }
  const { error } = await sb().auth.linkIdentity({ provider, options: { redirectTo: `${location.origin}/auth/callback` } });
  if (error) throw new Error(error.message || 'مقدرناش نربط الحساب دلوقتي. جرّب تاني.');
}

/** The signed-in person's name and phone (an account from Google may still need a phone). */
export async function myProfile() {
  // filter by id: other profiles can be visible too (e.g. a barber the customer chats with)
  const { data: u } = await sb().auth.getUser();
  if (!u.user) return null;
  const { data } = await sb().from('profiles').select('full_name, phone, role, phone_verified').eq('id', u.user.id).maybeSingle();
  return data as { full_name: string; phone: string | null; role: string; phone_verified?: boolean } | null;
}

/** «نسيت كلمة السر» by e-mail, step 1: a code goes to the account's recovery e-mail (shown masked). */
export const emailResetStart = (phone: string) =>
  post<{ sent: boolean; email: string; devCode?: string }>('/api/password/email', { phone });

/** Step 2: the code + a new password → signed in. */
export async function emailResetFinish(phone: string, code: string, password: string) {
  const s = await post<{ access_token?: string; refresh_token?: string; changed?: boolean }>('/api/password/email', { phone, code, password });
  if (s.access_token) await applySession(s);
  return !!s.access_token;
}

async function authed<T>(path: string, body: unknown): Promise<T> {
  const token = (await sb().auth.getSession()).data.session?.access_token;
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok || j.error) throw new Error(j.error || 'مقدرناش نكمل دلوقتي. جرّب تاني.');
  return j;
}
/** Recovery e-mail: send a code to it, then confirm with the code. */
export const recoveryEmailStart = (email: string) => authed<{ sent: boolean; devCode?: string }>('/api/email/start', { email });
export const recoveryEmailConfirm = (code: string) => authed<{ email: string }>('/api/email/confirm', { code });
