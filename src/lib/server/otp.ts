import 'server-only';
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { createClient } from '@supabase/supabase-js';
import { phoneCheck } from './phone-check';
import { sendSms, smsReady, smsText } from './sms';
import { beonReady, sendBeon } from './beon';
import { DB_DOWN } from './db-down';

/**
 * One-time codes on WhatsApp (Meta WhatsApp Cloud API, an approved AUTHENTICATION template with a
 * copy-code button). Server only. Settings (Vercel → Environment Variables, never in the app):
 *   WHATSAPP_TOKEN            permanent System User access token
 *   WHATSAPP_PHONE_NUMBER_ID  the sending number's ID (WhatsApp Manager → API setup)
 *   WHATSAPP_TEMPLATE         template name, e.g. ehlaqly_code
 *   WHATSAPP_TEMPLATE_LANG    template language code, default "ar"
 *   OTP_SECRET                any long random text, used to hash the codes
 * Local testing only: OTP_DEV_ECHO=1 returns the code instead of sending it (ignored on Vercel).
 */
type Purpose = 'signup' | 'reset' | 'link';
const TTL_MIN = 10;
const MAX_TRIES = 5;

const whatsappReady = () =>
  Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TEMPLATE && process.env.OTP_SECRET);
/** Running on a real host (Vercel or Railway), not a developer's machine. */
export const onHost = () => Boolean(process.env.VERCEL || process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME);
/** The site's own address is this machine (NEXT_PUBLIC_SITE_URL unset, or localhost / 127.0.0.1 / [::1]). */
const localSite = () => {
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return !site || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/i.test(site);
};
// never on a real host, and only when the site itself is on this machine (refactor PR 6)
export const devEcho = () => process.env.OTP_DEV_ECHO === '1' && !onHost() && localSite();
/**
 * Who sends our codes, per PHONE_CHECK (phone-check.ts): SMS, WhatsApp (Meta direct), WhatsApp by
 * BeOn, or nobody. Every channel needs OTP_SECRET (the codes are stored only as its HMAC).
 */
export type CodeChannel = 'sms' | 'whatsapp' | 'beon';
export const codeChannel = (): CodeChannel | null => {
  if (!process.env.OTP_SECRET) return null;
  const m = phoneCheck();
  if (m === 'sms' && smsReady()) return 'sms';
  if (m === 'whatsapp' && whatsappReady()) return 'whatsapp';
  if (m === 'beon' && beonReady()) return 'beon';
  return null;
};
export const otpOn = () => codeChannel() !== null || devEcho();

export function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('db');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const hash = (phone: string, purpose: string, code: string) =>
  createHmac('sha256', process.env.OTP_SECRET || 'dev-only-secret').update(`${phone}|${purpose}|${code}`).digest('hex');

async function sendWhatsApp(phone: string, code: string): Promise<boolean> {
  const version = process.env.WHATSAPP_API_VERSION || 'v25.0';
  const res = await fetch(`https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: phone.replace(/\D/g, ''),
      type: 'template',
      template: {
        name: process.env.WHATSAPP_TEMPLATE,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'ar' },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: code }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
        ],
      },
    }),
  }).catch(() => null);
  if (!res || !res.ok) {
    // status and Meta's error code only — never the token or the number
    const body = res ? await res.json().catch(() => ({})) as { error?: { code?: number } } : {};
    console.error('WhatsApp send failed:', res?.status ?? 'network', body.error?.code ?? '');
    return false;
  }
  return true;
}

/** The message was refused by the sender: counted for the admin (otp_daily). An error here changes nothing for the person. */
export async function markUnsent(id: string) {
  await admin().from('otp_codes').update({ failed_at: new Date().toISOString() }).eq('id', id);
}

/**
 * The counts in issueCode / issueMailCode are read before the new code is saved, so requests sent at the same moment
 * all pass them. This takes the same limits in one step: one message a minute per number or mailbox, 8 per address in 15 minutes.
 */
export const sendSlot = async (to: string, ip: string) =>
  (await allow(`code-send:${to}`, 60, 1)) && (await allow(`code-send-ip:${ip}`, 900, 8));

/** Creates and sends a code. Returns an Arabic error, or null (and the code itself in local dev echo). */
export async function issueCode(phone: string, purpose: Purpose, ip: string): Promise<{ error: string | null; status: number; devCode?: string }> {
  // paid messages: only the countries we serve (OTP_COUNTRIES, default Egypt), and a total per day for the whole site
  if (!otpCountryOk(phone)) return { error: 'الأكواد متاحة لأرقام مصر بس دلوقتي.', status: 400 };
  const db = admin();
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const day = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data: recent, error: re } = await db.from('otp_codes').select('created_at').eq('phone', phone).gte('created_at', day).order('created_at', { ascending: false });
  if (re) { console.error('otp: rate-limit lookup failed'); return { error: DB_DOWN, status: 503 }; }
  const list = recent ?? [];
  if (list[0] && Date.now() - new Date(list[0].created_at).getTime() < 60_000) return { error: 'استنى دقيقة قبل ما تطلب كود تاني.', status: 429 };
  if (list.filter((r) => r.created_at >= since).length >= 3) return { error: 'طلبت كود كتير. جرّب بعد ربع ساعة.', status: 429 };
  if (list.length >= 10) return { error: 'طلبت كود كتير النهارده. جرّب بكرة أو كلّم الدعم.', status: 429 };
  const { count: ipCount, error: ie } = await db.from('otp_codes').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('created_at', since);
  if (ie) { console.error('otp: rate-limit lookup failed'); return { error: DB_DOWN, status: 503 }; }
  if ((ipCount ?? 0) >= 8) return { error: 'محاولات كتير. استنى شوية وجرّب تاني.', status: 429 };
  if (!(await sendSlot(phone, ip))) return { error: 'محاولات كتير. استنى شوية وجرّب تاني.', status: 429 };

  if (!(await allow('otp-global', 86400, otpGlobalDaily()))) {
    console.error('otp: the daily total of paid codes is reached');
    return { error: 'الأكواد وقفت مؤقتاً. جرّب بعد شوية أو كلّم الدعم.', status: 503 };
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const id = randomUUID();
  const { error } = await db.from('otp_codes').insert({
    id, phone, purpose, ip, code_hash: hash(phone, purpose, code), expires_at: new Date(Date.now() + TTL_MIN * 60_000).toISOString(),
  });
  if (error) { console.error('otp insert failed'); return { error: 'حصلت مشكلة. جرّب تاني.', status: 500 }; }
  const channel = codeChannel();
  if (!channel) return devEcho() ? { error: null, status: 200, devCode: code } : { error: 'الأكواد مش متاحة دلوقتي.', status: 503 };
  if (channel === 'sms') {
    if (!(await sendSms(phone, smsText(code)))) {
      await markUnsent(id);
      return { error: 'مقدرناش نبعت الرسالة دلوقتي. اتأكد من الرقم وجرّب تاني.', status: 502 };
    }
    return { error: null, status: 200 };
  }
  const sent = channel === 'beon' ? await sendBeon(phone, code) : await sendWhatsApp(phone, code);
  if (!sent) {
    await markUnsent(id);
    return { error: 'مقدرناش نبعت الكود على واتساب. اتأكد إن الرقم عليه واتساب وجرّب تاني.', status: 502 };
  }
  return { error: null, status: 200 };
}

/** Code checks per phone in 15 minutes, on every route (sign-up, reset, link), whatever the IP. */
export const CHECKS_PER_15_MIN = 10;
/**
 * Tries per phone and IP in 24 hours, over all its codes, so asking for new codes doesn't buy more guesses (owner: 3).
 * Per phone AND IP: a stranger guessing from elsewhere can't lock the owner out of sign-up and reset for a day.
 * TRIES_PER_PHONE_DAY caps one number over every IP, so spreading guesses over many IPs still stops.
 */
export const TRIES_PER_DAY = 3;
export const TRIES_PER_PHONE_DAY = 20;
/** Paid codes the whole site sends in 24 hours (OTP_GLOBAL_DAILY, default 500). */
export const otpGlobalDaily = () => Math.max(1, Number(process.env.OTP_GLOBAL_DAILY) || 500);
/** Country codes we send paid codes to (OTP_COUNTRIES, comma separated, default «20» = Egypt). */
export const otpCountryOk = (e164: string) =>
  (process.env.OTP_COUNTRIES || '20').split(',').map((c) => c.trim()).filter(Boolean).some((c) => e164.startsWith('+' + c));

/**
 * Checks a code; on success it's used up and can't be used again.
 * Every check first TAKES one try with a compare-and-set on `attempts` (update … where attempts = what we read).
 * Checks sent at the same moment can't all read the same count and slip past MAX_TRIES: only one of them wins
 * the try, the others are refused without comparing the code.
 */
export async function checkCode(phone: string, purpose: Purpose, code: string, ip: string): Promise<string | null> {
  if (!/^\d{6}$/.test(code)) return 'الكود 6 أرقام.';
  if (!(await allow(`otp-check:${phone}`, 900, CHECKS_PER_15_MIN))) return 'محاولات كتير. استنى ربع ساعة وجرّب تاني.';
  if (!(await allow(`otp-tries:${phone}:${ip}`, 86400, TRIES_PER_DAY))) return 'جربت كتير النهارده. جرّب بكرة أو كلّم الدعم.';
  const db = admin();
  // every IP together: the tries summed over all of today's codes for this number
  const day = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data: today, error: te } = await db.from('otp_codes').select('attempts').eq('phone', phone).gte('created_at', day);
  if (te) { console.error('otp: tries lookup failed'); return DB_DOWN; }
  if ((today ?? []).reduce((n, r) => n + (r.attempts ?? 0), 0) >= TRIES_PER_PHONE_DAY) return 'جربت كتير النهارده. جرّب بكرة أو كلّم الدعم.';
  const { data: row, error: rowErr } = await db.from('otp_codes').select('id, code_hash, attempts, expires_at, consumed_at')
    .eq('phone', phone).eq('purpose', purpose).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
  if (rowErr) { console.error('otp: code lookup failed'); return DB_DOWN; }
  if (!row || row.consumed_at) return 'اطلب كود جديد.';
  if (new Date(row.expires_at).getTime() < Date.now()) return 'الكود خلص. اطلب كود جديد.';
  if (row.attempts >= MAX_TRIES) return 'جربت كتير. اطلب كود جديد.';
  const { data: took } = await db.from('otp_codes').update({ attempts: row.attempts + 1 })
    .eq('id', row.id).eq('attempts', row.attempts).is('consumed_at', null).select('id');
  if (!took?.length) return 'استنى ثانية وجرّب تاني.';   // another check of this code ran at the same moment
  const a = Buffer.from(row.code_hash, 'hex'), b = Buffer.from(hash(phone, purpose, code), 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return row.attempts + 1 >= MAX_TRIES ? 'جربت كتير. اطلب كود جديد.' : 'الكود مش مظبوط.';
  }
  const { data: used } = await db.from('otp_codes').update({ consumed_at: new Date().toISOString() }).eq('id', row.id).is('consumed_at', null).select('id');
  return used?.length ? null : 'اطلب كود جديد.';
}

/** The user id for a phone account, if any. */
export async function userIdForLogin(login: string): Promise<string | null> {
  const db = admin();
  const { data } = await db.rpc('auth_user_id_by_email', { p_email: login });
  return (data as string | null) ?? null;
}

/**
 * Railway's edge sets X-Real-IP to the client's address. Use the last proxy-appended
 * address if that header is missing. Ignore malformed values and use one fallback bucket.
 */
export function clientIp(h: Headers) {
  const realIp = h.get('x-real-ip')?.trim() ?? '';
  if (isIP(realIp)) return realIp;
  const forwardedIp = h.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? '';
  return isIP(forwardedIp) ? forwardedIp : 'local';
}

/**
 * Shared rate limit (database, same for every server instance). true = allowed.
 * If the database can't be reached, the request is REFUSED by default: a limit that switches itself off under
 * trouble protects nothing exactly when it matters (sign-up, codes, password resets, uploads, paid Google calls).
 * Pass failOpen only where a short outage of the limit is harmless (browsing nearby shops).
 */
export async function allow(key: string, windowSec: number, max: number, failOpen = false): Promise<boolean> {
  try {
    const { data, error } = await admin().rpc('rate_take', { p_key: key, p_window_sec: windowSec, p_max: max });
    if (error) { console.error('rate limit unavailable'); return failOpen; }
    return data !== false;
  } catch { console.error('rate limit unavailable'); return failOpen; }
}

/** Gives back the last hit of a key: the person got nothing for it. */
export async function giveBack(key: string): Promise<void> {
  try {
    const { data } = await admin().from('rate_hits').select('at').eq('key', key).order('at', { ascending: false }).limit(1).maybeSingle();
    if (data) await admin().from('rate_hits').delete().eq('key', key).eq('at', data.at);
  } catch { console.error('rate limit unavailable'); }
}
