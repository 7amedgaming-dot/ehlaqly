import 'server-only';
/**
 * WhatsApp «copy code» OTP through BeOn (Vodafone Egypt partner). Server only.
 * API: POST https://v3.api.beon.chat/api/v4/messages/otp, header `beon-token`.
 * We make the code ourselves (crypto, hashed in otp_codes: expiry, limits, lockout stay ours) and
 * pass it as `custom_code`; BeOn only delivers it with the approved authentication template.
 * Settings (Railway environment variables, never NEXT_PUBLIC_, never logged):
 *   BEON_API_KEY      the account's beon-token (BeOn → Settings / API)
 *   BEON_CHANNEL_ID   the WhatsApp channel id of احلقلي's number in BeOn (GET /partner/channels)
 *   BEON_LANG         optional, template language: ar (default), ar_EG, en, en_US
 * Switch it on with PHONE_CHECK=beon.
 */
type Env = Record<string, string | undefined>;
export const BEON_URL = 'https://v3.api.beon.chat/api/v4/messages/otp';
export const BEON_TEMPLATE_URL = 'https://v3.api.beon.chat/api/partner/messages/whatsapp/template';

export const beonReady = (env: Env = process.env) =>
  Boolean(env.BEON_API_KEY && /^\d+$/.test(String(env.BEON_CHANNEL_ID ?? '')));

/** The HTTP request for one code (pure, so it can be tested without sending anything). */
export function beonRequest(to: string, code: string, name = 'عميل احلقلي', env: Env = process.env): { url: string; init: RequestInit } | null {
  if (!beonReady(env)) return null;
  const lang = ['ar', 'ar_EG', 'en', 'en_US'].includes(String(env.BEON_LANG)) ? String(env.BEON_LANG) : 'ar';
  return {
    url: BEON_URL,
    init: {
      method: 'POST',
      headers: { 'beon-token': String(env.BEON_API_KEY), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        phoneNumber: to,                       // E.164, e.g. +201012345678
        name: name.slice(0, 60) || 'عميل احلقلي',
        type: 'whatsapp',
        channel_id: Number(env.BEON_CHANNEL_ID),
        custom_code: code,                     // string, keeps a leading 0
        lang,
      }),
    },
  };
}

/** Sends it. true = BeOn accepted it. Logs only the status and BeOn's short reason, never the key or the code. */
export async function sendBeon(to: string, code: string, name?: string): Promise<boolean> {
  const r = beonRequest(to, code, name);
  if (!r) return false;
  const res = await fetch(r.url, { ...r.init, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res) { console.error('BeOn send failed: network'); return false; }
  const j = (await res.json().catch(() => ({}))) as { status?: number; message?: string };
  if (!res.ok || (typeof j.status === 'number' && j.status >= 300)) {
    console.error('BeOn send failed:', res.status, String(j.message ?? '').slice(0, 80));   // e.g. «kindly charge your OTP balance»
    return false;
  }
  return true;
}
