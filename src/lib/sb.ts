/**
 * Supabase client for everything that uses the real database: real shops, booking requests, the
 * barber's requests screen and the admin panel. Only the public key is ever used in the browser.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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

/** The phone number is the login name (stored as this address; no email is ever sent to it). */
export const phoneEmail = (phone: string) => `${phone}@phone.ehlaqly.app`;
export type Role = 'customer' | 'barber';

/** New account: name + phone + password, made on our server, then this device is signed in. */
export async function signUpPhone(a: { name: string; phone: string; password: string; role: Role }) {
  const res = await fetch('/api/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string; exists?: boolean };
  if (!res.ok || !body.access_token || !body.refresh_token) {
    const e = new Error(body.error || 'مقدرناش نكمل دلوقتي. جرّب تاني.') as Error & { exists?: boolean };
    e.exists = body.exists;
    throw e;
  }
  const { error } = await sb().auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
  if (error) throw new Error('مقدرناش نكمل دلوقتي. جرّب تاني.');
}

/** Sign in with phone + password. */
export async function signInPhone(phone: string, password: string) {
  const { error } = await sb().auth.signInWithPassword({ email: phoneEmail(phone), password });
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

/** The signed-in person's name and phone (an account from Google may still need a phone). */
export async function myProfile() {
  const { data } = await sb().from('profiles').select('full_name, phone, role').maybeSingle();
  return data as { full_name: string; phone: string | null; role: string } | null;
}
