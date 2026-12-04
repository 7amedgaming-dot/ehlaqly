import { allow, clientIp } from '@/lib/server/otp';
import { emailOk, issueMailCode, mailOn, normEmail, userFromRequest } from '@/lib/server/mail';
import { loginOwner } from '@/lib/server/accounts';
import { privateCodeStarted } from '@/lib/server/recovery';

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
  const ip = clientIp(req.headers);
  if (!(await allow(`email-link-ip:${ip}`, 900, 12)) || !(await allow(`email-link-user:${me.id}`, 900, 6))
    || !(await allow(`email-link-address:${email}`, 900, 6))) {
    return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });
  }
  return privateCodeStarted({ sent: true }, async () => {
    const owner = await loginOwner(email);
    return owner && owner !== me.id ? null : issueMailCode(me.phone, email, 'email_verify', ip);
  });
}
