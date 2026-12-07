/**
 * Which ways in and which «نسيت كلمة السر» choices the sign-in screen shows, from what the server
 * says is switched on (GET /api/otp/send) and the social providers on in Supabase.
 * Pure, so the screen and the tests agree.
 */
export type CodeChannel = 'sms' | 'whatsapp' | 'beon' | null;
export type ServerAuth = { otp: boolean; channel: CodeChannel; reverse: boolean; email: boolean };
export type ResetWay = 'email' | 'whatsapp' | 'sms';

/**
 * «نسيت كلمة السر»: WhatsApp first (the main way, when a WhatsApp sender is set up), then e-mail
 * when e-mail codes are on. The first one is the one the screen opens on.
 */
export function resetWays(s: ServerAuth): ResetWay[] {
  const ways: ResetWay[] = [];
  if (s.reverse || (s.otp && (s.channel === 'whatsapp' || s.channel === 'beon'))) ways.push('whatsapp');
  else if (s.otp && s.channel === 'sms') ways.push('sms');
  if (s.email) ways.push('email');
  return ways;
}

/** Sign-in and sign-up with an e-mail + password need e-mail codes (the address is confirmed by a code). */
export const emailAccountsOn = (s: ServerAuth) => s.email;

/** Google, Apple and Facebook, in that order, each only when switched on in Supabase (Apple: decision 76). */
export function socialButtons(on: Partial<Record<'google' | 'apple' | 'facebook', boolean>> | null): ('google' | 'apple' | 'facebook')[] {
  if (!on) return [];
  return (['google', 'apple', 'facebook'] as const).filter((p) => on[p]);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** A real e-mail address (not a phone account's internal sign-in address). */
export function emailError(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  if (!EMAIL.test(e)) return 'اكتب إيميلك صح، زي name@gmail.com.';
  if (/@(phone|demo)\.ehlaqly\.app$/.test(e)) return 'الإيميل مش مظبوط.';
  return null;
}
