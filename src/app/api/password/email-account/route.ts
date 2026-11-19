import { admin, allow, clientIp } from '@/lib/server/otp';
import { checkMailCode, emailOk, issueMailCode, mailOn, maskEmail, normEmail } from '@/lib/server/mail';
import { emailOwner, setPasswordAndSignIn, tokenHeaders } from '@/lib/server/accounts';

/**
 * «نسيت كلمة السر» for an e-mail account (the code goes to the sign-in address itself).
 *   { email }                    → a code is e-mailed; same answer whether or not the account exists
 *   { email, code, password }    → new password, and signed in
 * (Phone accounts use /api/password/email with their recovery e-mail, or /api/password/reset.)
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!mailOn()) return Response.json({ error: 'الاسترجاع بالإيميل لسه مش متاح. كلّم الدعم.' }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { email?: string; code?: string; password?: string };
  const email = normEmail(String(body.email ?? ''));
  if (!emailOk(email) || /@(phone|demo)\.ehlaqly\.app$/.test(email)) return Response.json({ error: 'الإيميل مش مظبوط.' }, { status: 400 });
  const ip = clientIp(req.headers);
  if (!(await allow(`pwmail:${ip}`, 900, 20))) return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });

  const uid = await emailOwner(email).catch(() => null);
  if (!body.code) {
    if (uid) {
      const r = await issueMailCode(null, email, 'email_reset', ip);
      if (r.error) return Response.json({ error: r.error }, { status: r.status });
      if (r.devCode) return Response.json({ sent: true, email: maskEmail(email), devCode: r.devCode }, { headers: tokenHeaders });
    }
    return Response.json({ sent: true, email: maskEmail(email) });
  }

  const password = String(body.password ?? '');
  if (password.length < 6 || password.length > 72) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });
  const c = await checkMailCode(null, 'email_reset', String(body.code), email);
  if (c.error || !uid || c.email !== email) return Response.json({ error: c.error ?? 'الكود مش مظبوط.', code: true }, { status: 400 });
  // the code proves the address too, so a sign-up that was never confirmed is confirmed now
  await admin().auth.admin.updateUserById(uid, { email_confirm: true });
  const s = await setPasswordAndSignIn(uid, email, password);   // old sessions end
  if (s === 'failed') { console.error('email reset: update failed'); return Response.json({ error: 'مقدرناش نغيّر كلمة السر. جرّب تاني.' }, { status: 502 }); }
  if (!s) return Response.json({ changed: true });
  return Response.json(s, { headers: tokenHeaders });
}
