import { NextRequest } from 'next/server';

/**
 * New account with name + phone + password (customer or barber), before SMS codes exist.
 * The account is a real Supabase user, so every database rule (RLS, ownership) applies to it.
 * Sign-in later is phone + password on the device (src/lib/sb.ts → signInPhone).
 * The server key never leaves the server; only the new user's own session is returned.
 * The number is stored as unverified until SMS verification is connected.
 */
const PHONE = /^01[0125]\d{8}$/;
const hits = new Map<string, number[]>();
const phoneEmail = (phone: string) => `${phone}@phone.ehlaqly.app`;

function limited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 8; // at most 8 new accounts per hour from one address
}

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return Response.json({ error: 'إنشاء الحسابات مش متاح دلوقتي. جرّب بعد شوية.' }, { status: 503 });

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  if (limited(ip)) return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });

  let body: { name?: string; phone?: string; password?: string; role?: string };
  try { body = await req.json(); } catch { return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 }); }
  const name = String(body.name ?? '').trim().slice(0, 60);
  const phone = String(body.phone ?? '').replace(/\D/g, '');
  const password = String(body.password ?? '');
  const role = body.role === 'barber' ? 'barber' : 'customer';
  if (name.length < 2) return Response.json({ error: 'اكتب اسمك.' }, { status: 400 });
  if (!PHONE.test(phone)) return Response.json({ error: 'رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.' }, { status: 400 });
  if (password.length < 6 || password.length > 72) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });

  // 1. The user (the phone is the login name).
  const created = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: phoneEmail(phone), password, email_confirm: true, user_metadata: { name, phone, role } }),
  });
  if (!created.ok) {
    if (created.status === 422 || created.status === 409) {
      return Response.json({ error: 'الرقم ده عليه حساب بالفعل. ادخل بكلمة السر.', exists: true }, { status: 409 });
    }
    console.error('account: create failed', created.status);
    return Response.json({ error: 'مقدرناش نعمل الحساب دلوقتي. جرّب تاني.' }, { status: 502 });
  }

  // 2. Sign in to get the user's own session.
  const token = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: phoneEmail(phone), password }),
  });
  if (!token.ok) {
    console.error('account: sign-in failed', token.status);
    return Response.json({ error: 'اتعمل الحساب، بس مقدرناش ندخلك. جرّب تدخل بكلمة السر.' }, { status: 502 });
  }
  const session = (await token.json()) as { access_token: string; refresh_token: string };

  // 3. Profile: name and (unverified) phone.
  const prof = await fetch(`${url}/rest/v1/rpc/ensure_profile`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_name: name, p_phone: phone }),
  });
  if (!prof.ok) {
    console.error('account: profile failed', prof.status);
    return Response.json({ error: 'مقدرناش نحفظ بياناتك. جرّب تاني.' }, { status: 502 });
  }

  return Response.json({ access_token: session.access_token, refresh_token: session.refresh_token }, { headers: { 'Cache-Control': 'no-store' } });
}
