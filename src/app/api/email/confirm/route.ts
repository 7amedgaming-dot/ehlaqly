import { admin } from '@/lib/server/otp';
import { checkMailCode, maskEmail, userFromRequest } from '@/lib/server/mail';

/** Signed in: the code from the e-mail → that address is linked to the account (sign-in and recovery). */
export async function POST(req: Request) {
  const me = await userFromRequest(req);
  if (!me) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { code?: string };
  const r = await checkMailCode(me.phone, 'email_verify', String(body.code ?? ''));
  if (r.error || !r.email) return Response.json({ error: r.error ?? 'اطلب كود جديد.', code: true }, { status: 400 });
  const { error } = await admin().from('recovery_emails').upsert({ user_id: me.id, email: r.email, verified_at: new Date().toISOString() });
  if (error?.code === '23505') return Response.json({ error: 'الإيميل ده مربوط بحساب تاني.', exists: true }, { status: 409 });   // one account per e-mail
  if (error) { console.error('recovery email save failed'); return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 500 }); }
  return Response.json({ email: maskEmail(r.email) });
}
