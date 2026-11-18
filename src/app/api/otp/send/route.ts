import { mailOn } from '@/lib/server/mail';
import { NextRequest } from 'next/server';
import { phoneLogin, isE164 } from '@/lib/phone';
import { clientIp, issueCode, otpOn, userIdForLogin, type Purpose } from '@/lib/server/otp';
import { reverseOn, verifyNumber } from '@/lib/server/wa-verify';

/**
 * Sends a 6-digit code on WhatsApp.
 *  signup: only if the number has no account yet.
 *  reset:  answers the same whether or not the number has an account (no way to probe numbers).
 * If WhatsApp isn't connected yet: { otp: false } — sign-up continues without a code, reset is unavailable.
 */
/** Whether WhatsApp codes are switched on (the sign-in page hides the code step when they are not). */
export async function GET() {
  // reverse: the person sends us a WhatsApp message (takes priority); otp: we send them a code
  return Response.json({ otp: !reverseOn() && otpOn(), reverse: reverseOn(), number: reverseOn() ? verifyNumber() : null, email: mailOn() });
}

export async function POST(req: NextRequest) {
  let body: { phone?: string; purpose?: string };
  try { body = await req.json(); } catch { return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 }); }
  const phone = String(body.phone ?? '');
  const purpose = body.purpose === 'reset' ? 'reset' : body.purpose === 'signup' ? 'signup' : null;
  if (!isE164(phone) || !purpose) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
  if (!otpOn()) {
    return Response.json(purpose === 'signup' ? { otp: false } : { otp: false, error: 'استرجاع كلمة السر بالكود لسه مش متاح. كلّم الدعم.' },
      { status: purpose === 'signup' ? 200 : 503 });
  }

  const exists = Boolean(await userIdForLogin(phoneLogin(phone)).catch(() => null));
  if (purpose === 'signup' && exists) return Response.json({ error: 'الرقم ده عليه حساب بالفعل. ادخل بكلمة السر.', exists: true }, { status: 409 });
  if (purpose === 'reset' && !exists) return Response.json({ otp: true, sent: true });   // same answer, nothing sent

  const r = await issueCode(phone, purpose as Purpose, clientIp(req.headers));
  if (r.error) return Response.json({ error: r.error }, { status: r.status });
  return Response.json({ otp: true, sent: true, ...(r.devCode ? { devCode: r.devCode } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
}
