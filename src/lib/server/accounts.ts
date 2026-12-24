import 'server-only';
import { isIP } from 'node:net';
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
  const id = (data as string | null) ?? null;
  if (!id) return null;
  // «دخول سريع» (a guest on one device, no account) may confirm its number, but never owns it:
  // the number stays free for a real account, and «نسيت كلمة السر» never targets a guest
  const { data: u } = await admin().auth.admin.getUserById(id);
  return u.user?.is_anonymous ? null : id;
}

/**
 * An account (`keep`) just proved this number with a code: every guest («دخول سريع») that proved the same
 * number is the same person, so its bookings, favourites and the rest move to `keep` (merge_guest_account)
 * and its sign-in is deleted. A guest that never proved the number is left alone (anyone can type a number).
 * If a merge fails, the guest only loses the mark, so the number is free for `keep`.
 */
export async function mergeGuests(local: string, keep: string): Promise<void> {
  const db = admin();
  const { data } = await db.from('profiles').select('id').eq('phone', local).eq('phone_verified', true).neq('id', keep);
  for (const p of data ?? []) {
    const { data: u } = await db.auth.admin.getUserById(p.id);
    if (!u.user?.is_anonymous) continue;
    const merged = await db.rpc('merge_guest_account', { p_guest: p.id, p_into: keep });
    if (merged.error) {
      console.error('guest merge failed', merged.error.code);
      await db.from('profiles').update({ phone_verified: false }).eq('id', p.id);
      continue;
    }
    const gone = await db.auth.admin.deleteUser(p.id);
    if (gone.error) console.error('guest merge: delete sign-in failed', gone.error.status);
  }
}

/** Who holds this number as confirmed, other than `me`: null, a guest, or a real account. */
export async function verifiedHolder(local: string, me: string): Promise<{ id: string; guest: boolean } | null> {
  const db = admin();
  const { data, error } = await db.from('profiles').select('id').eq('phone', local).eq('phone_verified', true).neq('id', me).maybeSingle();
  if (error) throw new Error('db');
  if (!data) return null;
  const { data: u, error: ue } = await db.auth.admin.getUserById(data.id);
  if (ue) throw new Error('db');
  return { id: data.id, guest: !!u.user?.is_anonymous };
}

/** The account whose sign-in address is this e-mail. */
export async function emailOwner(email: string): Promise<string | null> {
  const { data, error } = await admin().rpc('auth_user_id_by_email', { p_email: email });
  if (error) throw new Error('db');
  return (data as string | null) ?? null;
}

/** The account an e-mail signs in to: its own sign-in address, else a linked (confirmed) e-mail. */
export async function loginOwner(email: string): Promise<string | null> {
  const { data, error } = await admin().rpc('login_owner', { p_email: email });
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

type Tokens = { access_token: string; refresh_token: string };

/**
 * The password request to Supabase Auth. Its limit is per address and this server has one address, so the person's
 * own is passed on (L03-23); Supabase only accepts that with a secret key. Without the key, or if it is refused, the
 * plain request is sent: a wrong key must never stop everybody signing in.
 */
export async function passwordToken(url: string, anon: string, email: string, password: string, ip?: string): Promise<Response> {
  const send = (headers: Record<string, string>) => fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ email, password }),
  });
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (secret && ip && isIP(ip)) {
    const r = await send({ apikey: secret, 'Sb-Forwarded-For': ip });
    if (r.status !== 401 && r.status !== 403) return r;
    console.error('sign-in: SUPABASE_SECRET_KEY refused', r.status);
  }
  return send({ apikey: anon });
}

/** Password grant. 'unconfirmed' = right password but the e-mail still needs its code. `ip` = the person's address. */
export async function passwordGrant(email: string, password: string, ip?: string): Promise<Tokens | 'wrong' | 'unconfirmed' | 'down'> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return 'down';
  const r = await passwordToken(url, anon, email, password, ip).catch(() => null);
  if (!r) return 'down';
  if (r.ok) { const j = (await r.json()) as Tokens; return { access_token: j.access_token, refresh_token: j.refresh_token }; }
  const j = (await r.json().catch(() => ({}))) as { error_code?: string; code?: string; msg?: string; error_description?: string };
  if (j.error_code === 'email_not_confirmed' || /not confirmed/i.test(String(j.msg ?? j.error_description ?? ''))) return 'unconfirmed';
  return r.status === 400 ? 'wrong' : 'down';
}

/** The signed-in user from the Bearer token (any kind of account). */
export async function requestUser(req: Request): Promise<{ id: string; email: string | null; anonymous: boolean } | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return null;
  const db = admin();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  // Auth can still recognize a token for a tombstoned profile. Service-key routes must
  // not treat that identity as active. A genuinely new account may have no profile yet.
  const { data: profile, error: profileError } = await db.from('profiles')
    .select('deleted_at, suspended_at').eq('id', data.user.id).maybeSingle();
  if (profileError || profile?.deleted_at || profile?.suspended_at) return null;
  return { id: data.user.id, email: data.user.email ?? null, anonymous: !!data.user.is_anonymous };
}

export const tokenHeaders = { 'Cache-Control': 'no-store' };

type Identity = { provider?: string; identity_data?: Record<string, unknown> | null };

/**
 * The e-mail a forgotten password can be reset through, or null.
 * Only proven addresses: a linked Google account's e-mail (Google confirmed it), else a recovery
 * e-mail the person confirmed with a code. Never an address someone just typed.
 */
export function provenEmail(identities: Identity[] | undefined, recovery: string | null): string | null {
  const g = (identities ?? []).find((i) => i.provider === 'google');
  const d = (g?.identity_data ?? {}) as Record<string, unknown>;
  const email = String(d.email ?? '').trim().toLowerCase();
  const verified = d.email_verified === true || d.email_verified === 'true';
  if (g && verified && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return email;
  return recovery ? recovery.trim().toLowerCase() : null;
}

export async function recoveryEmailFor(uid: string): Promise<string | null> {
  const db = admin();
  const { data: u, error: ue } = await db.auth.admin.getUserById(uid);
  const { data: rec, error: re } = await db.from('recovery_emails').select('email').eq('user_id', uid).maybeSingle();
  if (ue || re) throw new Error('db');
  return provenEmail(u.user?.identities as Identity[] | undefined, (rec as { email: string } | null)?.email ?? null);
}

/** Ends every other session of this user (after a password change). Keeps the one for this token. */
async function endOtherSessions(accessToken: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return false;
  const r = await fetch(`${url}/auth/v1/logout?scope=others`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${accessToken}` },
  }).catch(() => null);
  return !!r && r.status < 300;
}

/**
 * Sets a new password and ends every session the account had (a stolen session stops working).
 * Returns a fresh session for this device, or null if signing in again failed.
 */
export async function setPasswordAndSignIn(uid: string, login: string, password: string, ip?: string): Promise<Tokens | 'failed' | null> {
  const { error } = await admin().auth.admin.updateUserById(uid, { password });
  if (error) return 'failed';
  const s = await passwordGrant(login, password, ip);
  if (typeof s === 'string') return null;
  await endOtherSessions(s.access_token);
  return s;
}
