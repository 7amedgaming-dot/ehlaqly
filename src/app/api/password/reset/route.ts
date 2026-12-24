import { NextRequest } from 'next/server';
import { PW_MAX, PW_MIN } from '@/lib/password';
import { isE164, phoneLogin, profilePhone } from '@/lib/phone';
import { admin, allow, checkCode, clientIp, otpOn } from '@/lib/server/otp';
import { consume, reverseOn } from '@/lib/server/wa-verify';
import { phoneOwner, mergeGuests, setPasswordAndSignIn, signInEmailOf, tokenHeaders } from '@/lib/server/accounts';
import { dbDown } from '@/lib/server/db-down';

/**
 * «نسيت كلمة السر»: the code sent to the phone (SMS / WhatsApp) + a new password → signed in.
 * Works for phone accounts and for accounts where the phone was linked and verified.
 */
export async function POST(req: NextRequest) {
  if (!(otpOn() || reverseOn())) return Response.json({ error: 'استرجاع كلمة السر بالكود لسه مش متاح. كلّم الدعم.' }, { status: 503 });
  // a code check sets a new password: limit guesses per IP (checkCode also limits per phone)
  if (!(await allow('otp-check-ip:' + clientIp(req.headers), 900, 30))) return Response.json({ error: 'محاولات كتير. استنى ربع ساعة وجرّب تاني.' }, { status: 429 });
  let body: { phone?: string; code?: string; password?: string; verify?: string };
  try { body = await req.json(); } catch { return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 }); }
  const phone = String(body.phone ?? ''), password = String(body.password ?? '');
  if (!isE164(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
  if (password.length < PW_MIN || password.length > PW_MAX) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });

  const bad = reverseOn() ? await consume(String(body.verify ?? ''), phone, 'reset') : await checkCode(phone, 'reset', String(body.code ?? ''), clientIp(req.headers));
  if (bad) return Response.json({ error: bad, code: true }, { status: 400 });
  let uid: string | null;
  try { uid = await phoneOwner(phone); } catch { return dbDown('reset'); }
  if (!uid) return Response.json({ error: 'الكود مش مظبوط.', code: true }, { status: 400 });

  const s = await setPasswordAndSignIn(uid, (await signInEmailOf(uid)) ?? phoneLogin(phone), password, clientIp(req.headers));   // old sessions end
  if (s === 'failed') { console.error('reset: update failed'); return Response.json({ error: 'مقدرناش نغيّر كلمة السر. جرّب تاني.' }, { status: 502 }); }
  await mergeGuests(profilePhone(phone), uid);
  const mark = await admin().from('profiles').update({ phone_verified: true }).eq('id', uid);
  if (mark.error) console.error('reset: marking the phone verified failed', mark.error.message);
  if (!s) return Response.json({ changed: true });
  return Response.json(s, { headers: tokenHeaders });
}
