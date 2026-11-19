import { isE164, profilePhone } from '@/lib/phone';
import { admin, checkCode, clientIp, issueCode, otpOn } from '@/lib/server/otp';
import { phoneOwner, requestUser } from '@/lib/server/accounts';

/**
 * Signed in (Google / Apple / Facebook / e-mail): add a phone to the account, proven by a code.
 *   { phone }        → a code is sent to it (refused if the number already belongs to another account)
 *   { phone, code }  → the number is saved on the account as verified; it can then sign in with
 *                      phone + the account's password, and «نسيت كلمة السر» works by phone
 * Needs a phone check to be on (PHONE_CHECK). Accounts are never merged: a number that already has
 * its own account stays there.
 */
export const dynamic = 'force-dynamic';
const TAKEN = 'الرقم ده عليه حساب تاني. ادخل بيه، أو كلّم الدعم لو الرقم بتاعك.';

export async function POST(req: Request) {
  const me = await requestUser(req);
  if (!me) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  if (!otpOn()) return Response.json({ error: 'تأكيد الرقم بالكود لسه مش متاح.' }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { phone?: string; code?: string };
  const phone = String(body.phone ?? '');
  if (!isE164(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });

  const owner = await phoneOwner(phone).catch(() => undefined);
  if (owner === undefined) return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 502 });
  if (owner && owner !== me.id) return Response.json({ error: TAKEN, exists: true }, { status: 409 });

  if (!body.code) {
    const r = await issueCode(phone, 'link', clientIp(req.headers));
    if (r.error) return Response.json({ error: r.error }, { status: r.status });
    return Response.json({ sent: true, ...(r.devCode ? { devCode: r.devCode } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const bad = await checkCode(phone, 'link', String(body.code));
  if (bad) return Response.json({ error: bad, code: true }, { status: 400 });
  const db = admin();
  const { data: mine } = await db.from('profiles').select('id').eq('id', me.id).maybeSingle();
  if (!mine) return Response.json({ error: 'كمّل بياناتك الأول.' }, { status: 409 });
  const { error } = await db.from('profiles').update({ phone: profilePhone(phone), phone_verified: true }).eq('id', me.id);
  if (error) {
    // unique phone: someone else holds it unverified — the verified owner wins, never a merge
    if (error.code === '23505') {
      await db.from('profiles').update({ phone: null }).eq('phone', profilePhone(phone)).eq('phone_verified', false).neq('id', me.id);
      const again = await db.from('profiles').update({ phone: profilePhone(phone), phone_verified: true }).eq('id', me.id);
      if (!again.error) return Response.json({ linked: true, phone: profilePhone(phone) });
    }
    console.error('phone link: save failed');
    return Response.json({ error: TAKEN }, { status: 409 });
  }
  return Response.json({ linked: true, phone: profilePhone(phone) });
}
