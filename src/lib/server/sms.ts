import 'server-only';
/**
 * Sending one SMS (the 6-digit codes). Server only. Pick the provider with SMS_PROVIDER:
 *   twilio   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM (a number or a registered sender name)
 *            or TWILIO_MESSAGING_SERVICE_SID instead of TWILIO_FROM
 *   infobip  INFOBIP_BASE_URL (e.g. xxxxx.api.infobip.com), INFOBIP_API_KEY, INFOBIP_FROM
 * Keys live only in the host's environment variables, never in the app or in git.
 * A local Egyptian gateway can be added here as one more provider once it has a contract.
 */
type Env = Record<string, string | undefined>;
export type SmsRequest = { url: string; init: RequestInit };

export function smsProvider(env: Env = process.env): 'twilio' | 'infobip' | null {
  const p = String(env.SMS_PROVIDER ?? '').trim().toLowerCase();
  if (p === 'twilio' && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && (env.TWILIO_FROM || env.TWILIO_MESSAGING_SERVICE_SID)) return 'twilio';
  if (p === 'infobip' && env.INFOBIP_BASE_URL && env.INFOBIP_API_KEY && env.INFOBIP_FROM) return 'infobip';
  return null;
}
export const smsReady = (env: Env = process.env) => smsProvider(env) !== null;

/** The HTTP request for one message (pure, so it can be tested without sending anything). */
export function smsRequest(to: string, text: string, env: Env = process.env): SmsRequest | null {
  const p = smsProvider(env);
  if (p === 'twilio') {
    const form = new URLSearchParams({ To: to, Body: text });
    if (env.TWILIO_MESSAGING_SERVICE_SID) form.set('MessagingServiceSid', env.TWILIO_MESSAGING_SERVICE_SID);
    else form.set('From', String(env.TWILIO_FROM));
    const basic = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
    return {
      url: `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(String(env.TWILIO_ACCOUNT_SID))}/Messages.json`,
      init: { method: 'POST', headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() },
    };
  }
  if (p === 'infobip') {
    const host = String(env.INFOBIP_BASE_URL).replace(/^https?:\/\//, '').replace(/\/+$/, '');
    return {
      url: `https://${host}/sms/2/text/advanced`,
      init: {
        method: 'POST',
        headers: { Authorization: `App ${env.INFOBIP_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ messages: [{ from: env.INFOBIP_FROM, destinations: [{ to: to.replace(/^\+/, '') }], text }] }),
      },
    };
  }
  return null;
}

/** Sends it. true = the provider accepted it. Logs only the status, never the number or the keys. */
export async function sendSms(to: string, text: string): Promise<boolean> {
  const r = smsRequest(to, text);
  if (!r) return false;
  const res = await fetch(r.url, { ...r.init, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res || !res.ok) { console.error('SMS send failed:', smsProvider(), res?.status ?? 'network'); return false; }
  return true;
}

export const smsText = (code: string) => `كود احلقلي: ${code}\nمتديش الكود ده لحد.`;
