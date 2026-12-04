import { mailOn } from '@/lib/server/mail';
import { NextRequest } from 'next/server';
import { isE164 } from '@/lib/phone';
import { admin, allow, clientIp, codeChannel, issueCode, otpOn } from '@/lib/server/otp';
import { reverseOn, verifyNumber } from '@/lib/server/wa-verify';
import { phoneOwner, requestUser } from '@/lib/server/accounts';
import { phoneCheck } from '@/lib/server/phone-check';
import { privateCodeStarted } from '@/lib/server/recovery';

/**
 * Sends a 6-digit code by SMS or WhatsApp (whichever PHONE_CHECK switches on).
 *  signup: always sends; whether the number already has an account is said only after the code is
 *          checked (/api/account), so nobody can probe numbers from the sign-up page (R9.2).
 *  reset:  answers the same whether or not the number has an account (no way to probe numbers).
 * If no check is on: { otp: false } — sign-up continues without a code, reset by code is unavailable.
 */
/** The setup details are for the team only: a signed-in admin (Authorization: Bearer <token>). */
async function isAdmin(req: Request): Promise<boolean> {
  if (!req.headers.get('authorization')) return false;
  const me = await requestUser(req).catch(() => null);
  if (!me || me.anonymous) return false;
  const { data } = await admin().from('profiles').select('role').eq('id', me.id).maybeSingle();
  return data?.role === 'admin';
}

/** Which phone check is on (the sign-in page hides the code step when none is). */
export async function GET(req: Request) {
  // reverse: the person sends us a WhatsApp message (takes priority); otp: we send them a code
  return Response.json({
    otp: !reverseOn() && otpOn(), channel: codeChannel(),
    reverse: reverseOn(), number: reverseOn() ? verifyNumber() : null, email: mailOn(),
    // which setting is missing (yes / no only, never a value) so the owner can fix Railway: admins only
    ...((await isAdmin(req)) ? { setup: {
      mode: phoneCheck(), secret: Boolean(process.env.OTP_SECRET),
      beonKey: Boolean(process.env.BEON_API_KEY), beonChannel: /^\d+$/.test(String(process.env.BEON_CHANNEL_ID ?? '')),
    } } : {}),
  });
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

  const ip = clientIp(req.headers);
  if (purpose === 'reset') {
    if (!(await allow(`reset-code-ip:${ip}`, 900, 20)) || !(await allow(`reset-code-phone:${phone}`, 900, 10))) {
      return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });
    }
    return privateCodeStarted({ otp: true, sent: true, channel: codeChannel() }, async () => {
      const owner = await phoneOwner(phone);
      return owner ? issueCode(phone, 'reset', ip) : null;
    });
  }
  const r = await issueCode(phone, purpose, ip);
  if (r.error) return Response.json({ error: r.error }, { status: r.status });
  return Response.json({ otp: true, sent: true, channel: codeChannel(), ...(r.devCode ? { devCode: r.devCode } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
}
