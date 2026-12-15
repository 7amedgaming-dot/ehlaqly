/**
 * Supabase client for everything that uses the real database: real shops, booking requests, the
 * barber's requests screen and the admin panel. Only the public key is ever used in the browser.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { toAppError } from './errors';
import { TERMS_VERSION } from './terms';
import type { UserRole } from './types';
import type { Database } from './database.types';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
/** The real database is reachable (URL and public key set). */
export const sbAvailable = Boolean(url && key);

let client: SupabaseClient<Database> | null = null;
export function sb(): SupabaseClient {
  if (!url || !key) throw new Error('قاعدة البيانات مش متوصلة.');
  client ??= createClient<Database>(url, key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'ehlaqly-auth' } });
  // Legacy direct query callers retain their current interface until their types are migrated.
  return client as unknown as SupabaseClient;
}

/**
 * Calls a database function. On failure throws an AppError: the Arabic message to show, and its stable
 * code (errorCode(e) from ./errors) to branch on. `fn` must be a function in the generated schema; the
 * argument names of every call site are checked against it by src/lib/rpc-args.test.ts. Without a type
 * argument the result has the schema's return type for `fn` (`call<T>` still names a JSON result's shape).
 */
export async function call<T = never, N extends RpcName = RpcName>(fn: N, args: Record<string, unknown> = {}): Promise<[T] extends [never] ? RpcFunctions[N]['Returns'] : T> {
  const { data, error } = await sb().rpc(fn, args);
  if (error) throw await failed(error);
  return data as [T] extends [never] ? RpcFunctions[N]['Returns'] : T;
}

async function failed(error: { message?: string | null; hint?: string | null; code?: string | null }) {
  const e = toAppError(error);
  // decision 73: this device was signed out from another one; drop its sign-in here too
  if (e.code === 'session_ended') await sb().auth.signOut({ scope: 'local' }).catch(() => {});
  return e;
}

/**
 * Like call(), but when the database does not have `fn` yet (PostgREST PGRST202: its migration is not
 * applied in this environment) it runs `fallback` instead, so the app can ship before the SQL.
 */
export async function callOr<T>(fn: RpcName, args: Record<string, unknown>, fallback: () => Promise<T>): Promise<T> {
  const { data, error } = await sb().rpc(fn, args);
  if (error?.code === 'PGRST202') return fallback();
  if (error) throw await failed(error);
  return data as T;
}

/** A typed entry point for gradually migrating the legacy RPC callers. JSON-returning RPCs still
 * need runtime/result-shape validation; a generated schema cannot infer keys inside arbitrary JSON. */
type RpcFunctions = Database['public']['Functions'];
export type RpcName = keyof RpcFunctions;
type RpcArgs<N extends RpcName> = RpcFunctions[N]['Args'];
export function callRpc<N extends RpcName>(fn: N, ...params: Record<string, never> extends RpcArgs<N> ? [args?: RpcArgs<N>] : [args: RpcArgs<N>]): Promise<RpcFunctions[N]['Returns']> {
  return call<RpcFunctions[N]['Returns']>(fn, (params[0] ?? {}) as Record<string, unknown>);
}

/** The signed-in account's role, read from the database (never from the browser). */
export async function whoami() {
  const { data } = await sb().auth.getSession();
  if (!data.session) return null;
  return call<{ id: string; role: UserRole | null; is_admin: boolean }>('whoami');
}

/** Is someone signed in on this device with a real database account? */
export async function hasSession() {
  const { data } = await sb().auth.getSession();
  return !!data.session;
}

export type Role = 'customer' | 'barber';
export type ApiErr = Error & { exists?: boolean; code?: boolean; unconfirmed?: boolean };

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as T & { error?: string; exists?: boolean; code?: boolean; unconfirmed?: boolean };
  if (!res.ok || j.error) {
    const e = new Error(j.error || 'مقدرناش نكمل دلوقتي. جرّب تاني.') as ApiErr;
    e.exists = j.exists; e.code = j.code; e.unconfirmed = j.unconfirmed;
    throw e;
  }
  return j;
}
async function applySession(s: { access_token?: string; refresh_token?: string }) {
  if (!s.access_token || !s.refresh_token) throw new Error('مقدرناش نكمل دلوقتي. جرّب تاني.');
  const { error } = await sb().auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
  if (error) throw new Error('مقدرناش نكمل دلوقتي. جرّب تاني.');
}

/** New OTP customer flow. Registration proof lives only in component memory; it is never a URL or storage value. */
export async function verifyUnifiedPhone(phone: string, code: string): Promise<{ step: 'name'; proof: string } | { step: 'signed-in'; role: Role }> {
  const r = await post<{ step: 'name' | 'signed-in'; proof?: string; access_token?: string; refresh_token?: string }>('/api/auth/unified-phone', { action: 'verify', phone, code });
  if (r.step === 'name' && r.proof) return { step: 'name', proof: r.proof };
  if (r.step !== 'signed-in') throw new Error('مقدرناش نكمل دلوقتي. جرّب تاني.');
  await applySession(r);
  const me = await whoami();
  if (!me || me.is_admin || (me.role !== 'customer' && me.role !== 'barber')) throw new Error('ماقدرناش نكمل تسجيل الدخول. جرّب تاني.');
  return { step: 'signed-in', role: me.role };
}
export async function registerUnifiedPhone(proof: string, name: string, role: Role, password: string): Promise<Role> {
  await applySession(await post<{ access_token?: string; refresh_token?: string }>('/api/auth/unified-phone', { action: 'register', proof, name, role, password, accept: true }));
  const me = await whoami();
  if (!me || me.is_admin || me.role !== role) throw new Error('ماقدرناش نكمل تسجيل الدخول. جرّب تاني.');
  return role;
}

/** Sends a 6-digit code on WhatsApp. `otp: false` = codes aren't connected yet (sign-up goes on without one). */
export const sendCode = (phone: string, purpose: 'signup' | 'reset') =>
  post<{ otp: boolean; sent?: boolean; devCode?: string; channel?: 'sms' | 'whatsapp' | 'beon' | null }>('/api/otp/send', { phone, purpose });

/** Phone check by WhatsApp message: the page opens `link` and waits for checkStatus(id). */
export const startCheck = (phone: string, purpose: 'signup' | 'reset') =>
  post<{ id: string; code: string; number: string; link: string }>('/api/verify/start', { phone, purpose });
export async function checkStatus(id: string) {
  const r = await fetch(`/api/verify/status?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
  return (await r.json().catch(() => ({}))) as { verified?: boolean; expired?: boolean };
}

/** New account: name + phone (international) + password (+ the WhatsApp code or check), then this device is signed in. */
export async function signUpPhone(a: { name: string; phone: string; password: string; role: Role; code?: string; verify?: string }) {
  // only called after the person ticked «موافق على الشروط» (R9.8); the server refuses without it
  await applySession(await post<{ access_token?: string; refresh_token?: string }>('/api/account', { ...a, accept: true }));
}

/** «نسيت كلمة السر»: code + new password, then signed in. */
export async function resetPassword(phone: string, code: string, password: string, verify?: string) {
  const s = await post<{ access_token?: string; refresh_token?: string }>('/api/password/reset', { phone, code, password, verify });
  if (s.access_token) await applySession(s);
}

/**
 * Sign in with phone (international) + password. Goes through the server, so a phone that was
 * linked (and verified) on a Google or e-mail account signs in to that account too.
 */
export async function signInPhone(phone: string, password: string) {
  await applySession(await post<{ access_token?: string; refresh_token?: string }>('/api/signin', { phone, password }));
}

/** Sign in with e-mail + password. `unconfirmed` on the error = the address still needs its code. */
export async function signInEmail(email: string, password: string) {
  await applySession(await post<{ access_token?: string; refresh_token?: string }>('/api/signin', { email, password }));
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
export async function myProfile(strict = false) {
  // filter by id: other profiles can be visible too (e.g. a barber the customer chats with)
  const { data: u, error: authError } = await sb().auth.getUser();
  if (strict && (authError || !u.user)) throw new Error('ماقدرناش نكمل تسجيل الدخول. جرّب تاني.');
  if (!u.user) return null;
  const { data, error } = await sb().from('profiles').select('full_name, phone, role, phone_verified').eq('id', u.user.id).maybeSingle();
  // A failed profile read is not proof that this is a new account.
  if (strict && error) throw new Error('ماقدرناش نحمّل حسابك دلوقتي. جرّب تاني.');
  return data as { full_name: string; phone: string | null; role: string; phone_verified?: boolean } | null;
}

/**
 * «نسيت كلمة السر» by e-mail, step 1: a code goes to the account's proven e-mail (linked Google, or a
 * confirmed recovery e-mail). Same answer whether or not the number has one.
 */
export const emailResetStart = (phone: string) =>
  post<{ sent: boolean; message: string; devCode?: string }>('/api/password/email', { phone });

/** Step 2: is the code right? (not used up; step 3 uses it) */
export const emailResetCheck = (phone: string, code: string) =>
  post<{ ok: boolean }>('/api/password/email', { phone, code });

/** Step 3: the code + a new password → old sessions end, this device is signed in. */
export async function emailResetFinish(phone: string, code: string, password: string) {
  const s = await post<{ access_token?: string; refresh_token?: string; changed?: boolean }>('/api/password/email', { phone, code, password });
  if (s.access_token) await applySession(s);
  return !!s.access_token;
}

async function authed<T>(path: string, body: unknown): Promise<T> {
  const token = (await sb().auth.getSession()).data.session?.access_token;
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok || j.error) throw Object.assign(new Error(j.error || 'مقدرناش نكمل دلوقتي. جرّب تاني.'), { exists: !!(j as { exists?: boolean }).exists });
  return j;
}
/** Recovery e-mail: send a code to it, then confirm with the code. */
/** Pay a plan online through Paymob: the server makes the order and returns Paymob's hosted page (or free). */
export const paymobCheckout = (a: { shop: string; plan: string; cycle: 'month' | 'year'; coupon: string | null }) =>
  authed<{ url?: string; free?: boolean }>('/api/paymob/checkout', a);
export const recoveryEmailStart = (email: string) => authed<{ sent: boolean; devCode?: string }>('/api/email/start', { email });
export const recoveryEmailConfirm = (code: string) => authed<{ email: string }>('/api/email/confirm', { code });

/** E-mail account, step 1: name + e-mail + password → a code is e-mailed (shown masked). */
export const emailSignUp = (a: { name: string; email: string; password: string; role: Role; phone?: string }) =>
  post<{ sent: boolean; email: string; devCode?: string }>('/api/email-account', { ...a, accept: true });
/** A new code for an e-mail sign-up that isn't confirmed yet. */
export const emailResend = (email: string) =>
  post<{ sent: boolean; email: string; devCode?: string }>('/api/email-account', { email, resend: true });
/** Step 2: the code (+ the same password) → confirmed and signed in. false = confirmed, now sign in. */
export async function emailConfirm(email: string, code: string, password: string) {
  const s = await post<{ access_token?: string; refresh_token?: string; confirmed?: boolean }>('/api/email-account/confirm', { email, code, password });
  if (s.access_token) await applySession(s);
  return !!s.access_token;
}
/** «نسيت كلمة السر» for an e-mail account: a code to the address, then code + new password. */
export const emailAccountResetStart = (email: string) =>
  post<{ sent: boolean; email: string; devCode?: string }>('/api/password/email-account', { email });
export async function emailAccountResetFinish(email: string, code: string, password: string) {
  const s = await post<{ access_token?: string; refresh_token?: string }>('/api/password/email-account', { email, code, password });
  if (s.access_token) await applySession(s);
  return !!s.access_token;
}

/** Signed in: add a phone to this account (a code is sent to it, then confirmed). */
/** Signed in: add a phone. Codes on → { sent } then finish with the code; codes off → saved, not confirmed. */
export const linkPhoneStart = (phone: string) =>
  authed<{ sent?: boolean; devCode?: string; linked?: boolean; verified?: boolean; phone?: string }>('/api/phone/link', { phone });
export const linkPhoneFinish = (phone: string, code: string) => authed<{ linked: boolean; verified: boolean; phone: string }>('/api/phone/link', { phone, code });

/** Signed in without an account (Supabase anonymous sign-in): bookings stay on this device. */
export async function isAnonymous() {
  const { data } = await sb().auth.getUser();
  return !!(data.user as { is_anonymous?: boolean } | null)?.is_anonymous;
}

/**
 * A customer with no account: name + phone only, no password. This device gets its own anonymous
 * session (nobody else's account opens by typing a number); the name and phone go on its profile.
 * Already signed in → only the name / phone are saved.
 */
export async function guestSignIn(name: string, phone: string) {
  const fresh = !(await hasSession());
  if (fresh) {
    const { error } = await sb().auth.signInAnonymously();
    if (error) throw new Error(/anonymous/i.test(error.message) ? 'الحجز من غير حساب لسه مش متفعّل. ادخل بحساب Google.' : 'مقدرناش نكمل دلوقتي. جرّب تاني.');
  }
  await callRpc('ensure_profile', { p_name: name.trim(), p_phone: phone });
  // a new account on this device: the person ticked «موافق على الشروط» first (R9.8; every caller shows it)
  if (fresh) await callRpc('accept_terms', { p_version: TERMS_VERSION });
}

/** «حسابي»: how this account signs in, its linked e-mail (masked) and its phone. */
export type SignInWays = { login: 'phone' | 'email' | 'social'; email: string | null; phone: string | null; phone_verified: boolean };

/**
 * Signed in: add Google / Apple / Facebook to this account. Needs «Manual linking» switched on in
 * Supabase (Authentication → Sign In / Providers). Comes back to /auth/callback.
 */
export async function linkSocial(provider: Social, next: string) {
  try { localStorage.setItem('ehlaqly:intent', JSON.stringify({ next, link: true, provider })); } catch { /* ignore */ }
  const { error } = await sb().auth.linkIdentity({ provider, options: { redirectTo: `${location.origin}/auth/callback` } });
  if (error) throw new Error(/manual linking/i.test(error.message) ? 'ربط الحسابات لسه مش متفعّل.' : 'مقدرناش نربط الحساب دلوقتي.');
}

/** Which ways in this account has (e.g. ['email','google']); a phone account shows 'phone'. */
export async function myMethods(): Promise<string[]> {
  const { data } = await sb().auth.getUserIdentities();
  const list = (data?.identities ?? []).map((i) => i.provider);
  const { data: u } = await sb().auth.getUser();
  return list.map((p) => (p === 'email' && /@phone\.ehlaqly\.app$/.test(u.user?.email ?? '') ? 'phone' : p));
}

/** The linked Google / Facebook accounts, with the e-mail each shows. */
export async function linkedSocial(): Promise<{ provider: Social; email: string | null }[]> {
  const { data } = await sb().auth.getUserIdentities();
  return (data?.identities ?? [])
    .filter((i) => i.provider === 'google' || i.provider === 'facebook' || i.provider === 'apple')
    .map((i) => ({ provider: i.provider as Social, email: String((i.identity_data as { email?: string } | undefined)?.email ?? '') || null }));
}

/**
 * Unlink Google / Facebook, only if the account keeps another way in (phone or e-mail with a
 * password, or another linked account). Needs «Manual linking» on in Supabase.
 */
export async function unlinkSocial(provider: Social) {
  const { data } = await sb().auth.getUserIdentities();
  const all = data?.identities ?? [];
  const target = all.find((i) => i.provider === provider);
  if (!target) return;
  if (!canUnlink(all.map((i) => i.provider), provider)) throw new Error('مينفعش تفك الربط ده: هو الطريقة الوحيدة اللي بتدخل بيها. ضيف رقم موبايل وكلمة سر الأول.');
  const { error } = await sb().auth.unlinkIdentity(target);
  if (error) throw new Error(/manual linking/i.test(error.message) ? 'فك الربط لسه مش متفعّل.' : 'مقدرناش نفك الربط دلوقتي. جرّب تاني.');
}

/** First Google / Facebook sign-in, but the person already has a phone account: remove the empty new one. */
export const discardNewSocial = () => authed<{ removed: boolean }>('/api/account/discard-social', {});

/** true = after removing `provider`, at least one way in stays. */
export function canUnlink(providers: string[], provider: string) {
  return providers.filter((p) => p !== provider).length > 0;
}
