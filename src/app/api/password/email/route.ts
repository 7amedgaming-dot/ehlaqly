import { NextRequest } from 'next/server';
import { isE164, phoneLogin } from '@/lib/phone';
import { admin, allow, clientIp, userIdForLogin } from '@/lib/server/otp';
import { checkMailCode, issueMailCode, mailOn, maskEmail } from '@/lib/server/mail';

/**
 * «نسيت كلمة السر» by e-mail.
 *   { phone }                    → a code goes to the account's recovery e-mail (answer shows it masked)
 *   { phone, code, password }    → new password, and signed in
 */
export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !mailOn()) return Response.json({ error: 'الاسترجاع بالإيميل لسه مش متاح. كلّم الدعم.' }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { phone?: string; code?: string; password?: string };
  const phone = String(body.phone ?? '');
  if (!isE164(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
  const ip = clientIp(req.headers);
  if (!(await allow(`pwmail:${ip}`, 900, 20))) return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });

  const uid = await userIdForLogin(phoneLogin(phone));
  const db = admin();
  const rec = uid ? (await db.from('recovery_emails').select('email').eq('user_id', uid).maybeSingle()).data as { email: string } | null : null;

  if (!body.code) {
    if (!uid || !rec) return Response.json({ error: 'الرقم ده مفيش عليه إيميل استرجاع. كلّم الدعم على واتساب.', noEmail: true }, { status: 404 });
    const r = await issueMailCode(phone, rec.email, 'email_reset', ip);
    if (r.error) return Response.json({ error: r.error }, { status: r.status });
    return Response.json({ sent: true, email: maskEmail(rec.email), ...(r.devCode ? { devCode: r.devCode } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const password = String(body.password ?? '');
  if (password.length < 6 || password.length > 72) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });
  const c = await checkMailCode(phone, 'email_reset', String(body.code));
  if (c.error || !uid || !rec || c.email !== rec.email) return Response.json({ error: c.error ?? 'الكود مش مظبوط.', code: true }, { status: 400 });
  const { error } = await db.auth.admin.updateUserById(uid, { password });
  if (error) { console.error('reset by mail: update failed'); return Response.json({ error: 'مقدرناش نغيّر كلمة السر. جرّب تاني.' }, { status: 502 }); }

  const token = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: phoneLogin(phone), password }),
  });
  if (!token.ok) return Response.json({ changed: true });
  const s = (await token.json()) as { access_token: string; refresh_token: string };
  return Response.json({ access_token: s.access_token, refresh_token: s.refresh_token }, { headers: { 'Cache-Control': 'no-store' } });
}
