import { NextRequest } from 'next/server';
import { isE164, phoneLogin } from '@/lib/phone';
import { clientIp, userIdForLogin } from '@/lib/server/otp';
import { reverseOn, start } from '@/lib/server/wa-verify';

/**
 * Starts a phone check by WhatsApp message: returns { id, code, link } — the page opens `link`
 * (WhatsApp with the code pre-typed) and waits for /api/verify/status.
 *  signup: refused if the number already has an account.
 *  reset:  same answer whether or not the number has an account.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!reverseOn()) return Response.json({ error: 'التأكيد بواتساب لسه مش متاح.' }, { status: 503 });
  let body: { phone?: string; purpose?: string };
  try { body = await req.json(); } catch { return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 }); }
  const phone = String(body.phone ?? '');
  const purpose = body.purpose === 'reset' ? 'reset' : body.purpose === 'signup' ? 'signup' : null;
  if (!isE164(phone) || !purpose) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
  if (purpose === 'signup' && (await userIdForLogin(phoneLogin(phone)))) {
    return Response.json({ error: 'الرقم ده عليه حساب بالفعل. ادخل بكلمة السر.', exists: true }, { status: 409 });
  }
  const r = await start(phone, purpose, clientIp(req.headers));
  if ('error' in r) return Response.json({ error: r.error }, { status: r.status });
  return Response.json({ id: r.id, code: r.code, number: r.number, link: r.link }, { headers: { 'Cache-Control': 'no-store' } });
}
