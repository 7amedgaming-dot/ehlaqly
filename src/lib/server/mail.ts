import 'server-only';
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';
import { admin, allow, CHECKS_PER_15_MIN, devEcho, markUnsent, onHost, sendSlot, TRIES_PER_DAY, TRIES_PER_PHONE_DAY } from './otp';
import { DB_DOWN } from './db-down';
import { requestUser } from './accounts';

/**
 * E-mail codes (confirm a recovery e-mail, reset a forgotten password). Server only.
 * Settings (host environment variables, never in the app). Either an e-mail API over HTTPS
 * (needed on hosts that block mail ports, like Railway's Hobby plan):
 *   RESEND_API_KEY   from resend.com (domain ehlaqly.com verified there)
 * or SMTP:
 *   SMTP_HOST   e.g. smtp.hostinger.com     SMTP_PORT  465 (SSL) or 587
 *   SMTP_USER   e.g. no-reply@ehlaqly.com   SMTP_PASS  that mailbox's password
 *   MAIL_FROM   optional, e.g. "احلقلي <no-reply@ehlaqly.com>"
 * Local testing only: OTP_DEV_ECHO=1 returns the code instead of sending it.
 */
type MailPurpose = 'email_verify' | 'email_reset' | 'email_signup';
const TTL_MIN = 5;
const MAX_TRIES = 5;

const smtpReady = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
/** The key the codes are hashed with. On a real host only OTP_SECRET: no fallback to another key (refactor PR 6). */
const codeSecret = () => process.env.OTP_SECRET || (onHost() ? null : 'dev-only-secret');
let noSecretLogged = false;
const secretOk = () => {
  if (codeSecret()) return true;
  if (!noSecretLogged) { noSecretLogged = true; console.error('mail codes are off: OTP_SECRET is not set on this host'); }
  return false;
};
export const mailReady = () => (Boolean(process.env.RESEND_API_KEY) || smtpReady()) && secretOk();
export const mailOn = () => mailReady() || devEcho();

export const maskEmail = (e: string) => e.replace(/^(.)[^@]*/, '$1***');
export const normEmail = (e: string) => e.trim().toLowerCase();
export const emailOk = (e: string) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e) && e.length <= 254;

const hash = (phone: string, purpose: string, email: string, code: string) =>
  createHmac('sha256', codeSecret() ?? 'unset')
    .update(`${phone}|${purpose}|${email}|${code}`).digest('hex');

async function send(to: string, code: string, purpose: MailPurpose) {
  const what = purpose === 'email_reset' ? 'تغيير كلمة السر' : 'تأكيد الإيميل';
  const text = `كود ${what} في احلقلي: ${code}
الكود شغال ${TTL_MIN} دقيقة. لو مش إنت اللي طلبته، تجاهل الرسالة دي.`;
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;color:#1d1b18">
    <p>كود ${what} في <b>احلقلي</b>:</p>
    <p style="font-size:32px;letter-spacing:6px;font-weight:700;color:#0B5BD3;direction:ltr;text-align:right">${code}</p>
    <p style="color:#6b665f">الكود شغال ${TTL_MIN} دقيقة. لو مش إنت اللي طلبته، تجاهل الرسالة دي.</p></div>`;
  await deliver(to, `${code} كود ${what} - احلقلي`, text, html);
}

/**
 * Creates and e-mails a code tied to this phone account and address.
 * phone = null: an e-mail account (sign-up, reset) — the code is tied to the address alone.
 */
export async function issueMailCode(phone: string | null, email: string, purpose: MailPurpose, ip: string):
  Promise<{ error: string | null; status: number; devCode?: string }> {
  const db = admin();
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const mine = db.from('otp_codes').select('created_at').in('purpose', ['email_verify', 'email_reset', 'email_signup']);
  const { data: recent, error: re } = await (phone ? mine.eq('phone', phone) : mine.is('phone', null).eq('email', email))
    .gte('created_at', since).order('created_at', { ascending: false });
  if (re) { console.error('mail code: rate-limit lookup failed'); return { error: DB_DOWN, status: 503 }; }
  const list = recent ?? [];
  if (list[0] && Date.now() - new Date(list[0].created_at).getTime() < 60_000) return { error: 'استنى دقيقة قبل ما تطلب كود تاني.', status: 429 };
  if (list.length >= 4) return { error: 'طلبت كود كتير. جرّب بعد ربع ساعة.', status: 429 };
  const { count: ipCount, error: ie } = await db.from('otp_codes').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('created_at', since);
  if (ie) { console.error('mail code: rate-limit lookup failed'); return { error: DB_DOWN, status: 503 }; }
  if ((ipCount ?? 0) >= 8) return { error: 'محاولات كتير. استنى شوية وجرّب تاني.', status: 429 };
  if (!(await sendSlot(phone ?? email, ip))) return { error: 'محاولات كتير. استنى شوية وجرّب تاني.', status: 429 };

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const id = randomUUID();
  const { error } = await db.from('otp_codes').insert({
    id, phone, purpose, ip, email, code_hash: hash(phone ?? '', purpose, email, code), expires_at: new Date(Date.now() + TTL_MIN * 60_000).toISOString(),
  });
  if (error) { console.error('mail code insert failed'); return { error: 'حصلت مشكلة. جرّب تاني.', status: 500 }; }
  if (devEcho() && !mailReady()) return { error: null, status: 200, devCode: code };
  try { await send(email, code, purpose); } catch {
    console.error('mail send failed');
    await markUnsent(id);
    return { error: 'مقدرناش نبعت الإيميل دلوقتي. جرّب تاني بعد شوية.', status: 502 };
  }
  return { error: null, status: 200 };
}

/**
 * Checks the latest code; on success it's used up. Returns the e-mail it was sent to.
 * phone = null: an e-mail account's code, found by `email`.
 */
export async function checkMailCode(phone: string | null, purpose: MailPurpose, code: string, ip: string, email?: string, opts: { keep?: boolean } = {}): Promise<{ error: string | null; email?: string }> {
  if (!/^\d{6}$/.test(code)) return { error: 'الكود 6 أرقام.' };
  if (!phone && !email) return { error: 'اطلب كود جديد.' };
  if (!(await allow(`mail-check:${phone ?? email}`, 900, CHECKS_PER_15_MIN))) {
    return { error: 'محاولات كتير. استنى ربع ساعة وجرّب تاني.' };
  }
  // the same 24-hour cap as phone codes: per address and IP, and per address over every IP
  const who = phone ?? String(email).toLowerCase();
  if (!(await allow(`mail-tries:${who}:${ip}`, 86400, TRIES_PER_DAY)) || !(await allow(`mail-tries-all:${who}`, 86400, TRIES_PER_PHONE_DAY))) {
    return { error: 'جربت كتير النهارده. جرّب بكرة أو كلّم الدعم.' };
  }
  const db = admin();
  const q = db.from('otp_codes').select('id, code_hash, attempts, expires_at, email, consumed_at').eq('purpose', purpose);
  const { data: row } = await (phone ? q.eq('phone', phone) : q.is('phone', null).eq('email', String(email)))
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
  const invalid = { error: 'الكود مش صالح. اطلب كود جديد لو محتاج.' };
  if (!row || !row.email || row.consumed_at || row.attempts >= MAX_TRIES || new Date(row.expires_at).getTime() < Date.now()) return invalid;
  const { data: took } = await db.from('otp_codes').update({ attempts: row.attempts + 1 })
    .eq('id', row.id).eq('attempts', row.attempts).is('consumed_at', null).select('id');
  if (!took?.length) return invalid;
  const a = Buffer.from(row.code_hash, 'hex'), b = Buffer.from(hash(phone ?? '', purpose, row.email, code), 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return invalid;
  if (opts.keep) return { error: null, email: row.email };   // checked, not used up yet (the next step uses it)
  const { data: used } = await db.from('otp_codes').update({ consumed_at: new Date().toISOString() }).eq('id', row.id).is('consumed_at', null).select('id');
  return used?.length ? { error: null, email: row.email } : invalid;
}

/** The signed-in user from a Bearer token, with their account phone (from the sign-in address). */
export async function userFromRequest(req: Request): Promise<{ id: string; phone: string } | null> {
  const u = await requestUser(req);
  const m = u?.email?.match(/^(\d{8,15})@phone\.ehlaqly\.app$/);
  return u && m ? { id: u.id, phone: `+${m[1]}` } : null;
}

/** Sends one e-mail through Resend (HTTPS) or SMTP, whichever is set. Throws on failure. */
export async function deliver(to: string, subject: string, text: string, html?: string, idempotencyKey?: string) {
  if (process.env.RESEND_API_KEY) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`, 'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      body: JSON.stringify({ from: process.env.MAIL_FROM || 'احلقلي <no-reply@ehlaqly.com>', to: [to], subject, text, html }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) { console.error('resend failed:', r.status); throw new Error('mail'); }
    return;
  }
  const port = Number(process.env.SMTP_PORT || 465);
  const t = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,   // don't keep the person waiting
  });
  await t.sendMail({ from: process.env.MAIL_FROM || `احلقلي <${process.env.SMTP_USER}>`, to, subject, text, html });
}

/** E-mails a one-time password-reset link (admin accounts). The link itself is never logged. */
export async function sendResetLink(to: string, link: string) {
  const text = `طلبت تغيير كلمة سر حساب الإدارة في احلقلي.
افتح اللينك ده واختار كلمة سر جديدة (شغال مرة واحدة ولمدة محدودة):
${link}
لو مش إنت اللي طلبته، تجاهل الرسالة دي وكلمة السر مش هتتغير.`;
  const safe = link.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;color:#1d1b18">
    <p>طلبت تغيير كلمة سر حساب الإدارة في <b>احلقلي</b>.</p>
    <p><a href="${safe}" style="display:inline-block;background:#0B5BD3;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700">اختار كلمة سر جديدة</a></p>
    <p style="color:#6b665f">اللينك شغال مرة واحدة ولمدة محدودة. لو مش إنت اللي طلبته، تجاهل الرسالة دي وكلمة السر مش هتتغير.</p></div>`;
  await deliver(to, 'تغيير كلمة سر الإدارة - احلقلي', text, html);
}
