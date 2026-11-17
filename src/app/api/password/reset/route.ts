import { NextRequest } from 'next/server';
import { isE164, phoneLogin } from '@/lib/phone';
import { admin, checkCode, otpOn, userIdForLogin } from '@/lib/server/otp';
import { consume, reverseOn } from '@/lib/server/wa-verify';

/** «نسيت كلمة السر»: the code from WhatsApp + a new password → signed in with the new password. */
export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !(otpOn() || reverseOn())) return Response.json({ error: 'استرجاع كلمة السر بالكود لسه مش متاح. كلّم الدعم.' }, { status: 503 });
  let body: { phone?: string; code?: string; password?: string; verify?: string };
  try { body = await req.json(); } catch { return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 }); }
  const phone = String(body.phone ?? ''), password = String(body.password ?? '');
  if (!isE164(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
  if (password.length < 6 || password.length > 72) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });

  const bad = reverseOn() ? await consume(String(body.verify ?? ''), phone, 'reset') : await checkCode(phone, 'reset', String(body.code ?? ''));
  if (bad) return Response.json({ error: bad, code: true }, { status: 400 });
  const uid = await userIdForLogin(phoneLogin(phone));
  if (!uid) return Response.json({ error: 'الكود مش مظبوط.', code: true }, { status: 400 });

  const db = admin();
  const { error } = await db.auth.admin.updateUserById(uid, { password });
  if (error) { console.error('reset: update failed'); return Response.json({ error: 'مقدرناش نغيّر كلمة السر. جرّب تاني.' }, { status: 502 }); }
  await db.from('profiles').update({ phone_verified: true }).eq('id', uid);

  const token = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: phoneLogin(phone), password }),
  });
  if (!token.ok) return Response.json({ error: 'اتغيرت كلمة السر. ادخل بيها دلوقتي.' }, { status: 200 });
  const s = (await token.json()) as { access_token: string; refresh_token: string };
  return Response.json({ access_token: s.access_token, refresh_token: s.refresh_token }, { headers: { 'Cache-Control': 'no-store' } });
}
