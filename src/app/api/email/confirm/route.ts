import { admin, allow, clientIp } from '@/lib/server/otp';
import { checkMailCode, maskEmail, userFromRequest } from '@/lib/server/mail';
import { loginOwner } from '@/lib/server/accounts';

/** Signed in: the code from the e-mail → that address is linked to the account (sign-in and recovery). */
export async function POST(req: Request) {
  const me = await userFromRequest(req);
  if (!me) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  if (!(await allow(`email-link-check-ip:${clientIp(req.headers)}`, 900, 30))) {
    return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { code?: string };
  const r = await checkMailCode(me.phone, 'email_verify', String(body.code ?? ''), clientIp(req.headers));
  if (r.error || !r.email) return Response.json({ error: r.error ?? 'اطلب كود جديد.', code: true }, { status: 400 });
  const owner = await loginOwner(r.email).catch(() => undefined);
  if (owner === undefined) return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 502 });
  if (owner && owner !== me.id) return Response.json({ error: 'الإيميل ده مربوط بحساب تاني.', exists: true }, { status: 409 });
  const { error } = await admin().from('recovery_emails').upsert({ user_id: me.id, email: r.email, verified_at: new Date().toISOString() });
  if (error?.code === '23505') return Response.json({ error: 'الإيميل ده مربوط بحساب تاني.', exists: true }, { status: 409 });   // one account per e-mail
  if (error) { console.error('recovery email save failed'); return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 500 }); }
  return Response.json({ email: maskEmail(r.email) });
}
