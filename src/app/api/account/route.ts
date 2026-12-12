import { NextRequest } from 'next/server';
import { PW_MAX, PW_MIN } from '@/lib/password';
import { isE164, phoneLogin, profilePhone } from '@/lib/phone';
import { admin, allow, checkCode, clientIp, otpOn } from '@/lib/server/otp';
import { consume, reverseOn } from '@/lib/server/wa-verify';
import { clearUnfinished, phoneOwner, mergeGuests } from '@/lib/server/accounts';
import { NEED_TERMS, TERMS_VERSION, acceptedTerms } from '@/lib/terms';

/**
 * New account: name + phone (any country) + password, customer or barber.
 * When a phone check is on (PHONE_CHECK: SMS / WhatsApp), the code sent to the number is required and the number is
 * saved as verified. Until then the account is made without a code and the number stays unverified.
 * The server key never leaves the server; only the new user's own session is returned.
 */

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return Response.json({ error: 'إنشاء الحسابات مش متاح دلوقتي. جرّب بعد شوية.' }, { status: 503 });
  if (!(await allow('account:' + clientIp(req.headers), 3600, 8))) return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });

  let body: { name?: string; phone?: string; password?: string; role?: string; code?: string; verify?: string; accept?: boolean };
  try { body = await req.json(); } catch { return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 }); }
  const name = String(body.name ?? '').trim().slice(0, 60);
  const phone = String(body.phone ?? '');
  const password = String(body.password ?? '');
  const role = body.role === 'barber' ? 'barber' : 'customer';
  if (name.length < 2) return Response.json({ error: 'اكتب اسمك.' }, { status: 400 });
  if (!isE164(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
  if (password.length < PW_MIN || password.length > PW_MAX) return Response.json({ error: 'كلمة السر لازم تكون 8 حروف أو أرقام على الأقل.' }, { status: 400 });
  if (!acceptedTerms(body)) return Response.json({ error: NEED_TERMS, terms: true }, { status: 400 });   // R9.8: before the account exists

  // 1. The phone check (when connected): a WhatsApp message from the number, or a code sent to it.
  const verified = reverseOn() || otpOn();
  if (reverseOn()) {
    const bad = await consume(String(body.verify ?? ''), phone, 'signup');
    if (bad) return Response.json({ error: bad, code: true }, { status: 400 });
  } else if (otpOn()) {
    const bad = await checkCode(phone, 'signup', String(body.code ?? ''), clientIp(req.headers));
    if (bad) return Response.json({ error: bad, code: true }, { status: 400 });
  }

  // 2. One account per number: a phone account, or the number linked and verified on another account.
  //    A sign-up for this number that someone started outside the app and never finished is cleared.
  //    Only answered after the code check (when codes are on), so a stranger can't probe numbers (R9.2).
  let owner: string | null;
  try { owner = await phoneOwner(phone); } catch {
    // never guess «free» on a database error: that would make a second account for the number
    console.error('account: phone owner lookup failed');
    return Response.json({ error: 'مقدرناش نتأكد من الرقم دلوقتي. جرّب تاني بعد شوية.' }, { status: 503 });
  }
  if (owner && !(await clearUnfinished(owner))) return Response.json({ error: 'الرقم ده عليه حساب بالفعل. ادخل بكلمة السر.', exists: true }, { status: 409 });

  // 3. The user (the phone is the sign-in name).
  const created = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
    // app_metadata can only be set with the server key: the database lets phone-domain accounts in only with this mark
    body: JSON.stringify({ email: phoneLogin(phone), password, email_confirm: true, user_metadata: { name, phone, role }, app_metadata: { made_by: 'ehlaqly-server' } }),
  });
  if (!created.ok) {
    if (created.status === 422 || created.status === 409) return Response.json({ error: 'الرقم ده عليه حساب بالفعل. ادخل بكلمة السر.', exists: true }, { status: 409 });
    console.error('account: create failed', created.status);
    return Response.json({ error: 'مقدرناش نعمل الحساب دلوقتي. جرّب تاني.' }, { status: 502 });
  }
  const uid = ((await created.json()) as { id: string }).id;

  // 4. Their own session.
  const token = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: phoneLogin(phone), password }),
  });
  if (!token.ok) { console.error('account: sign-in failed', token.status); return Response.json({ error: 'اتعمل الحساب، بس مقدرناش ندخلك. جرّب تدخل بكلمة السر.' }, { status: 502 }); }
  const session = (await token.json()) as { access_token: string; refresh_token: string };

  // 5. Profile: name and phone (verified when the code was checked).
  const prof = await fetch(`${url}/rest/v1/rpc/ensure_profile`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_name: name, p_phone: profilePhone(phone) }),
  });
  if (!prof.ok) { console.error('account: profile failed', prof.status); return Response.json({ error: 'مقدرناش نحفظ بياناتك. جرّب تاني.' }, { status: 502 }); }
  // the account exists by now: a failed write is logged (and shows in the admin), not turned into a failed sign-up
  const terms = await admin().from('profiles').update({ terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString() }).eq('id', uid);
  if (terms.error) console.error('account: saving the accepted terms failed', terms.error.message);
  if (verified) {
    await mergeGuests(profilePhone(phone), uid);
    const mark = await admin().from('profiles').update({ phone_verified: true }).eq('id', uid);
    if (mark.error) console.error('account: marking the phone verified failed', mark.error.message);
  }

  return Response.json({ access_token: session.access_token, refresh_token: session.refresh_token, verified }, { headers: { 'Cache-Control': 'no-store' } });
}
