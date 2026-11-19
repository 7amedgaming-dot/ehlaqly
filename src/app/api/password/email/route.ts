import { NextRequest } from 'next/server';
import { isE164, phoneLogin } from '@/lib/phone';
import { allow, clientIp } from '@/lib/server/otp';
import { checkMailCode, issueMailCode, mailOn } from '@/lib/server/mail';
import { phoneOwner, recoveryEmailFor, setPasswordAndSignIn, signInEmailOf, tokenHeaders } from '@/lib/server/accounts';

/**
 * «نسيت كلمة السر» by e-mail, for a phone account.
 *   { phone }                   → a 6-digit code (5 minutes, one use) goes to the account's proven e-mail:
 *                                 the linked Google account's e-mail, or a confirmed recovery e-mail.
 *                                 The answer is the same whether or not the number has an account or an
 *                                 e-mail, so nobody can probe numbers. No e-mail → the support path.
 *   { phone, code }             → checks the code (not used up yet) so the page can ask for the new password
 *   { phone, code, password }   → new password; every old session ends; this device is signed in
 */
export const dynamic = 'force-dynamic';
const SENT = 'لو الرقم ده عليه حساب مربوط بإيميل موثّق، هيوصلك عليه كود من 6 أرقام خلال دقيقة. لو ماوصلش، كلّم الدعم.';

export async function POST(req: NextRequest) {
  if (!mailOn()) return Response.json({ error: 'الاسترجاع بالإيميل لسه مش متاح. كلّم الدعم.' }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { phone?: string; code?: string; password?: string };
  const phone = String(body.phone ?? '');
  if (!isE164(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
  const ip = clientIp(req.headers);
  if (!(await allow(`pwmail:${ip}`, 900, 20)) || !(await allow(`pwmail-phone:${phone}`, 900, 10))) {
    return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });
  }

  const uid = await phoneOwner(phone).catch(() => null);
  const email = uid ? await recoveryEmailFor(uid).catch(() => null) : null;

  if (!body.code) {
    if (uid && email) {
      // limits (one a minute, 4 per 15 min) are kept inside; their errors aren't shown, so nothing leaks
      const r = await issueMailCode(phone, email, 'email_reset', ip);
      if (r.devCode) return Response.json({ sent: true, message: SENT, devCode: r.devCode }, { headers: tokenHeaders });
    }
    return Response.json({ sent: true, message: SENT }, { headers: tokenHeaders });
  }

  const keep = body.password === undefined;   // step 2: only check the code
  const c = await checkMailCode(phone, 'email_reset', String(body.code), undefined, { keep });
  if (c.error || !uid || !email || c.email !== email) return Response.json({ error: c.error ?? 'الكود مش مظبوط.', code: true }, { status: 400 });
  if (keep) return Response.json({ ok: true });

  const password = String(body.password ?? '');
  if (password.length < 6 || password.length > 72) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });
  const s = await setPasswordAndSignIn(uid, (await signInEmailOf(uid)) ?? phoneLogin(phone), password);
  if (s === 'failed') { console.error('reset by mail: update failed'); return Response.json({ error: 'مقدرناش نغيّر كلمة السر. جرّب تاني.' }, { status: 502 }); }
  if (!s) return Response.json({ changed: true });
  return Response.json(s, { headers: tokenHeaders });
}
