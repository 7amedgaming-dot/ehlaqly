import 'server-only';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { admin, allow } from './otp';
import { phoneCheck } from './phone-check';

/**
 * Phone check by an incoming WhatsApp message (server only).
 *  1. start(): makes a 6-digit code for the phone and returns a wa.me link with the code pre-typed.
 *  2. The person sends it from their own WhatsApp to احلقلي's number.
 *  3. Meta's webhook (signed with the app secret) reaches /api/whatsapp/webhook → markVerified().
 *  4. The page sees `verified` and finishes sign-up / password reset with the check id (consume()).
 * Settings (Vercel, never in the app):
 *   WHATSAPP_VERIFY_NUMBER  احلقلي's WhatsApp number in international digits, e.g. 201055380055
 *   WHATSAPP_APP_SECRET     the Meta app secret (checks the webhook signature)
 *   WHATSAPP_VERIFY_TOKEN   any long random text, also typed in Meta's webhook settings
 *   OTP_SECRET              any long random text (hashes the codes)
 * Optional, to answer «اتأكد رقمك» on WhatsApp: WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID.
 */
export type CheckPurpose = 'signup' | 'reset';
const TTL_MIN = 15;

export const reverseOn = () => phoneCheck() === 'wa-reverse' &&
  Boolean(process.env.WHATSAPP_VERIFY_NUMBER && process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_VERIFY_TOKEN && process.env.OTP_SECRET);
export const verifyNumber = () => (process.env.WHATSAPP_VERIFY_NUMBER || '').replace(/\D/g, '');

export const codeHash = (phone: string, purpose: CheckPurpose, code: string, secret = process.env.OTP_SECRET || '') =>
  createHmac('sha256', secret).update(`wa|${phone}|${purpose}|${code}`).digest('hex');

/** The pre-typed WhatsApp message. The code is the only part the server reads. */
export const messageText = (code: string) => `كود تأكيد احلقلي: ${code}`;

/** Finds a 6-digit code in a message (Arabic-Indic digits allowed). */
export function extractCode(text: string): string | null {
  const latin = String(text || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const m = latin.match(/(?:^|\D)(\d{6})(?!\d)/);
  return m ? m[1] : null;
}

/** Meta signs each webhook body: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). */
export function signatureOk(raw: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith('sha256=') || !secret) return false;
  const want = Buffer.from(createHmac('sha256', secret).update(raw, 'utf8').digest('hex'), 'hex');
  const got = Buffer.from(header.slice(7), 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Meta's webhook handshake token, compared in constant time. An empty setting never matches. */
export function tokenOk(given: string | null, expected: string): boolean {
  if (!given || !expected) return false;
  const a = createHmac('sha256', 'wa-token').update(given).digest(), b = createHmac('sha256', 'wa-token').update(expected).digest();
  return timingSafeEqual(a, b);
}

type WaPayload = { entry?: { changes?: { value?: { messages?: { from?: string; type?: string; text?: { body?: string }; button?: { text?: string } }[] } }[] }[] };
/** Incoming text messages as { phone: "+20…", text }. */
export function incomingMessages(payload: unknown): { phone: string; text: string }[] {
  const out: { phone: string; text: string }[] = [];
  for (const e of (payload as WaPayload)?.entry ?? []) {
    for (const c of e.changes ?? []) {
      for (const m of c.value?.messages ?? []) {
        const from = String(m.from ?? '').replace(/\D/g, '');
        const text = m.text?.body ?? m.button?.text ?? '';
        if (from.length >= 8 && text) out.push({ phone: '+' + from, text });
      }
    }
  }
  return out;
}

/** Starts a check. Returns the check id and the wa.me link, or an Arabic error. */
export async function start(phone: string, purpose: CheckPurpose, ip: string) {
  if (!(await allow('wa-start-ip:' + ip, 900, 10)) || !(await allow('wa-start-phone:' + phone, 900, 5))) {
    return { error: 'محاولات كتير. استنى ربع ساعة وجرّب تاني.', status: 429 as const };
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const { data, error } = await admin().from('wa_checks').insert({
    phone, purpose, ip, code_hash: codeHash(phone, purpose, code), expires_at: new Date(Date.now() + TTL_MIN * 60_000).toISOString(),
  }).select('id').single();
  if (error || !data) { console.error('wa check insert failed'); return { error: 'حصلت مشكلة. جرّب تاني.', status: 500 as const }; }
  const number = verifyNumber();
  return {
    id: data.id as string, code, number,
    link: `https://wa.me/${number}?text=${encodeURIComponent(messageText(code))}`,
    status: 200 as const,
  };
}

/** Webhook: a message from `phone` with a code → the matching open check is verified. */
export async function markVerified(phone: string, code: string): Promise<boolean> {
  const db = admin();
  const now = new Date().toISOString();
  const { data: rows } = await db.from('wa_checks').select('id, purpose, code_hash')
    .eq('phone', phone).is('verified_at', null).gte('expires_at', now).order('created_at', { ascending: false }).limit(5);
  for (const r of rows ?? []) {
    const a = Buffer.from(r.code_hash as string, 'hex'), b = Buffer.from(codeHash(phone, r.purpose as CheckPurpose, code), 'hex');
    if (a.length === b.length && timingSafeEqual(a, b)) {
      await db.from('wa_checks').update({ verified_at: now }).eq('id', r.id).is('verified_at', null);
      return true;
    }
  }
  return false;
}

/** The page asks: did the message arrive? Only the id is needed (it is a random UUID). */
export async function status(id: string): Promise<{ verified: boolean; expired: boolean } | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const { data } = await admin().from('wa_checks').select('verified_at, expires_at, consumed_at').eq('id', id).maybeSingle();
  if (!data) return null;
  return { verified: !!data.verified_at && !data.consumed_at, expired: !data.verified_at && new Date(data.expires_at).getTime() < Date.now() };
}

/** Uses a verified check once, for the same phone and purpose. Returns an Arabic error or null. */
export async function consume(id: string, phone: string, purpose: CheckPurpose): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/.test(String(id || ''))) return 'ابعت رسالة التأكيد على واتساب الأول.';
  const db = admin();
  const { data } = await db.from('wa_checks').select('phone, purpose, verified_at, consumed_at, created_at').eq('id', id).maybeSingle();
  if (!data || data.phone !== phone || data.purpose !== purpose) return 'ابعت رسالة التأكيد من نفس الرقم.';
  if (!data.verified_at) return 'لسه رسالتك ما وصلتش. ابعتها من واتساب على نفس الرقم.';
  if (data.consumed_at || Date.now() - new Date(data.created_at).getTime() > 60 * 60_000) return 'التأكيد ده خلص. ابدأ من الأول.';
  const { data: used } = await db.from('wa_checks').update({ consumed_at: new Date().toISOString() }).eq('id', id).is('consumed_at', null).select('id');
  return used?.length ? null : 'التأكيد ده خلص. ابدأ من الأول.';
}

/** Optional: answer the person on WhatsApp (free inside the 24-hour window they opened). */
export async function replyOk(phone: string) {
  const token = process.env.WHATSAPP_TOKEN, pid = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !pid) return;
  const version = process.env.WHATSAPP_API_VERSION || 'v25.0';
  await fetch(`https://graph.facebook.com/${version}/${pid}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: phone.replace(/\D/g, ''), type: 'text', text: { body: '✅ اتأكد رقمك. ارجع لاحلقلي وكمّل.' } }),
  }).catch(() => null);
}
