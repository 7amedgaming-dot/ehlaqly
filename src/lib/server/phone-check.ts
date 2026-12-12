import 'server-only';
/**
 * Which way (if any) a phone number is checked. One switch, separate from who sends the code.
 * Server only. Setting (host environment variables):
 *   PHONE_CHECK = off          no check: sign-up never waits on a code (the default)
 *               = sms          a 6-digit code by SMS (needs SMS_PROVIDER + its keys, see sms.ts)
 *               = whatsapp     a 6-digit code on WhatsApp (needs the WHATSAPP_* template settings, see otp.ts)
 *               = beon         a 6-digit WhatsApp copy-code message sent by BeOn (BEON_API_KEY + BEON_CHANNEL_ID, see beon.ts)
 *               = wa-reverse   the person sends us a WhatsApp message with the code (see wa-verify.ts)
 * Anything else, or a mode whose keys are missing, means "off": a missing key never blocks sign-up.
 */
export type PhoneCheck = 'off' | 'sms' | 'whatsapp' | 'beon' | 'wa-reverse';

export function phoneCheck(env: Record<string, string | undefined> = process.env): PhoneCheck {
  const v = String(env.PHONE_CHECK ?? '').trim().toLowerCase();
  return v === 'sms' || v === 'whatsapp' || v === 'beon' || v === 'wa-reverse' ? v : 'off';
}
