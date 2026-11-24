import { clientIp } from '@/lib/server/otp';
import { emailOk, issueMailCode, mailOn, normEmail, userFromRequest } from '@/lib/server/mail';
import { loginOwner } from '@/lib/server/accounts';

/**
 * Signed in with a phone: send a code to the e-mail the person wants to link («اربط إيميل»). Once
 * confirmed it signs in with the same password and gets «نسيت كلمة السر» codes. An e-mail that
 * already belongs to another account is refused (never merged).
 */
export async function POST(req: Request) {
  if (!mailOn()) return Response.json({ error: 'الإيميل لسه مش متاح. جرّب بعدين.' }, { status: 503 });
  const me = await userFromRequest(req);
  if (!me) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  const email = normEmail(String(body.email ?? ''));
  if (!emailOk(email) || /@(phone|demo)\.ehlaqly\.app$/.test(email)) return Response.json({ error: 'الإيميل مش مظبوط.' }, { status: 400 });
  const owner = await loginOwner(email).catch(() => undefined);
  if (owner === undefined) return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 502 });
  if (owner && owner !== me.id) return Response.json({ error: 'الإيميل ده مربوط بحساب تاني.', exists: true }, { status: 409 });
  const r = await issueMailCode(me.phone, email, 'email_verify', clientIp(req.headers));
  if (r.error) return Response.json({ error: r.error }, { status: r.status });
  return Response.json({ sent: true, ...(r.devCode ? { devCode: r.devCode } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
}
