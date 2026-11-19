import { admin } from '@/lib/server/otp';
import { emailOk, maskEmail, normEmail, userFromRequest } from '@/lib/server/mail';

/** Persist only the verified Google identity e-mail; never trust a client-supplied address. */
export async function POST(req: Request) {
  const me = await userFromRequest(req);
  if (!me) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });

  const db = admin();
  const { data, error } = await db.auth.admin.getUserById(me.id);
  if (error || !data.user) return Response.json({ error: 'مقدرناش نتحقق من حسابك.' }, { status: 401 });

  const google = data.user.identities?.find((identity) => identity.provider === 'google');
  const identityData = (google?.identity_data ?? {}) as Record<string, unknown>;
  const email = normEmail(String(identityData.email ?? ''));
  const verified = identityData.email_verified === true || Boolean(identityData.email_verified_at);
  if (!google || !verified || !emailOk(email)) {
    return Response.json({ error: 'Google لازم يكون مربوط ببريد إلكتروني موثّق.' }, { status: 400 });
  }

  const { error: saveError } = await db.from('recovery_emails').upsert({
    user_id: me.id, email, verified_at: new Date().toISOString(),
  });
  if (saveError) {
    console.error('social recovery email save failed');
    return Response.json({ error: 'اتربط Google، لكن مقدرناش نحفظ بريد الاسترداد. جرّب من إعدادات حسابك.' }, { status: 500 });
  }
  return Response.json({ email: maskEmail(email) }, { headers: { 'Cache-Control': 'no-store' } });
}
