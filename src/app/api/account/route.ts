import { NextRequest } from 'next/server';
import { isE164, phoneLogin, profilePhone } from '@/lib/phone';
import { admin, checkCode, clientIp, otpOn } from '@/lib/server/otp';

/**
 * New account: name + phone (any country) + password, customer or barber.
 * When WhatsApp codes are connected, the code sent to the number is required and the number is
 * saved as verified. Until then the account is made without a code and the number stays unverified.
 * The server key never leaves the server; only the new user's own session is returned.
 */
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  recent.push(now); hits.set(ip, recent);
  return recent.length > 8;
}

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return Response.json({ error: 'إنشاء الحسابات مش متاح دلوقتي. جرّب بعد شوية.' }, { status: 503 });
  if (limited(clientIp(req.headers))) return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });

  let body: { name?: string; phone?: string; password?: string; role?: string; code?: string };
  try { body = await req.json(); } catch { return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 }); }
  const name = String(body.name ?? '').trim().slice(0, 60);
  const phone = String(body.phone ?? '');
  const password = String(body.password ?? '');
  const role = body.role === 'barber' ? 'barber' : 'customer';
  if (name.length < 2) return Response.json({ error: 'اكتب اسمك.' }, { status: 400 });
  if (!isE164(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
  if (password.length < 6 || password.length > 72) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });

  // 1. The WhatsApp code (when connected).
  const verified = otpOn();
  if (verified) {
    const bad = await checkCode(phone, 'signup', String(body.code ?? ''));
    if (bad) return Response.json({ error: bad, code: true }, { status: 400 });
  }

  // 2. The user (the phone is the sign-in name).
  const created = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: phoneLogin(phone), password, email_confirm: true, user_metadata: { name, phone, role } }),
  });
  if (!created.ok) {
    if (created.status === 422 || created.status === 409) return Response.json({ error: 'الرقم ده عليه حساب بالفعل. ادخل بكلمة السر.', exists: true }, { status: 409 });
    console.error('account: create failed', created.status);
    return Response.json({ error: 'مقدرناش نعمل الحساب دلوقتي. جرّب تاني.' }, { status: 502 });
  }
  const uid = ((await created.json()) as { id: string }).id;

  // 3. Their own session.
  const token = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: phoneLogin(phone), password }),
  });
  if (!token.ok) { console.error('account: sign-in failed', token.status); return Response.json({ error: 'اتعمل الحساب، بس مقدرناش ندخلك. جرّب تدخل بكلمة السر.' }, { status: 502 }); }
  const session = (await token.json()) as { access_token: string; refresh_token: string };

  // 4. Profile: name and phone (verified when the code was checked).
  const prof = await fetch(`${url}/rest/v1/rpc/ensure_profile`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_name: name, p_phone: profilePhone(phone) }),
  });
  if (!prof.ok) { console.error('account: profile failed', prof.status); return Response.json({ error: 'مقدرناش نحفظ بياناتك. جرّب تاني.' }, { status: 502 }); }
  if (verified) await admin().from('profiles').update({ phone_verified: true }).eq('id', uid);

  return Response.json({ access_token: session.access_token, refresh_token: session.refresh_token, verified }, { headers: { 'Cache-Control': 'no-store' } });
}
