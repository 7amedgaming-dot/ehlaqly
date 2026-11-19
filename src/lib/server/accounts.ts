import { phoneLogin, profilePhone } from '@/lib/phone';
import { admin } from './otp';

/**
 * Account lookups shared by sign-up, sign-in and linking. Server only (service key).
 * Kept in one place so a later move away from Supabase Auth changes this file, not every route.
 */

/** The account that owns this phone: its sign-in alias, or a profile where it was verified. */
export async function phoneOwner(e164: string): Promise<string | null> {
  const { data, error } = await admin().rpc('phone_owner', { p_login: phoneLogin(e164), p_local: profilePhone(e164) });
  if (error) throw new Error('db');
  return (data as string | null) ?? null;
}

/** The account whose sign-in address is this e-mail. */
export async function emailOwner(email: string): Promise<string | null> {
  const { data, error } = await admin().rpc('auth_user_id_by_email', { p_email: email });
  if (error) throw new Error('db');
  return (data as string | null) ?? null;
}

export async function signInEmailOf(uid: string): Promise<string | null> {
  const { data } = await admin().rpc('auth_email_of', { p_user: uid });
  return (data as string | null) ?? null;
}

/**
 * A sign-up nobody finished (never confirmed, never signed in, no profile) is removed so the real
 * owner can make their account. Stops someone from holding a phone or e-mail they don't own by
 * starting a sign-up for it outside the app. true = it was removed.
 */
export async function clearUnfinished(uid: string): Promise<boolean> {
  const db = admin();
  const { data } = await db.rpc('auth_user_unfinished', { p_user: uid });
  if (data !== true) return false;
  const { error } = await db.auth.admin.deleteUser(uid);
  return !error;
}

export type Tokens = { access_token: string; refresh_token: string };

/** Password grant. 'unconfirmed' = right password but the e-mail still needs its code. */
export async function passwordGrant(email: string, password: string): Promise<Tokens | 'wrong' | 'unconfirmed' | 'down'> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return 'down';
  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  }).catch(() => null);
  if (!r) return 'down';
  if (r.ok) { const j = (await r.json()) as Tokens; return { access_token: j.access_token, refresh_token: j.refresh_token }; }
  const j = (await r.json().catch(() => ({}))) as { error_code?: string; code?: string; msg?: string; error_description?: string };
  if (j.error_code === 'email_not_confirmed' || /not confirmed/i.test(String(j.msg ?? j.error_description ?? ''))) return 'unconfirmed';
  return r.status === 400 ? 'wrong' : 'down';
}

/** The signed-in user from the Bearer token (any kind of account). */
export async function requestUser(req: Request): Promise<{ id: string; email: string | null } | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return null;
  const { data } = await admin().auth.getUser(token);
  return data.user ? { id: data.user.id, email: data.user.email ?? null } : null;
}

export const tokenHeaders = { 'Cache-Control': 'no-store' };
