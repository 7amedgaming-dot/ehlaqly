import { admin, allow, clientIp } from '@/lib/server/otp';
import { emailOk, issueMailCode, mailOn, maskEmail, normEmail } from '@/lib/server/mail';
import { emailOwner, loginOwner } from '@/lib/server/accounts';

/**
 * E-mail sign-up, step 1: { name, email, password, role } → the account is made unconfirmed and a
 * 6-digit code is e-mailed (Resend). Step 2 is /api/email-account/confirm.
 *   { email, resend: true } → a new code for an account that isn't confirmed yet.
 * A confirmed address answers «already has an account». An unconfirmed one can be started again
 * (a new code); its password is set only in step 2, by the person who gets the code.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!mailOn()) return Response.json({ error: 'التسجيل بالإيميل لسه مش متاح.' }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { name?: string; email?: string; password?: string; role?: string; resend?: boolean; phone?: string };
  const email = normEmail(String(body.email ?? ''));
  const ip = clientIp(req.headers);
  if (!emailOk(email) || /@(phone|demo)\.ehlaqly\.app$/.test(email)) return Response.json({ error: 'الإيميل مش مظبوط.' }, { status: 400 });
  if (!(await allow('email-signup:' + ip, 3600, 10))) return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });

  const db = admin();
  const uid = await emailOwner(email).catch(() => null);
  // linked to a phone account in «حسابي»: that account signs in with it, never a second account
  if (!uid && (await loginOwner(email).catch(() => null))) return Response.json({ error: 'الإيميل ده مربوط بحساب تاني. ادخل بيه بكلمة السر.', exists: true }, { status: 409 });
  const existing = uid ? (await db.auth.admin.getUserById(uid)).data.user : null;
  if (existing?.email_confirmed_at) return Response.json({ error: 'الإيميل ده عليه حساب بالفعل. ادخل بكلمة السر.', exists: true }, { status: 409 });

  if (!body.resend) {
    const name = String(body.name ?? '').trim().slice(0, 60);
    const password = String(body.password ?? '');
    const role = body.role === 'barber' ? 'barber' : 'customer';
    if (name.length < 2) return Response.json({ error: 'اكتب اسمك.' }, { status: 400 });
    if (password.length < 6 || password.length > 72) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });
    // the phone goes on the profile when the address is confirmed (not confirmed itself: no phone code yet)
    const phone = String(body.phone ?? '').trim();
    if (phone && !/^01[0125]\d{8}$/.test(phone) && !/^\+[1-9]\d{7,14}$/.test(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
    const meta = { name, role, phone };
    // A started (unconfirmed) sign-up keeps its password here: anyone can call this step, so changing
    // it would let a stranger set the password the real owner then confirms. Step 2 sets the password
    // typed by whoever holds the code.
    const r = existing
      ? await db.auth.admin.updateUserById(existing.id, { user_metadata: meta })
      : await db.auth.admin.createUser({ email, password, email_confirm: false, user_metadata: meta });
    if (r.error) { console.error('email signup: user failed'); return Response.json({ error: 'مقدرناش نعمل الحساب دلوقتي. جرّب تاني.' }, { status: 502 }); }
  } else if (!existing) {
    return Response.json({ sent: true, email: maskEmail(email) });   // same answer: nothing to resend
  }

  const c = await issueMailCode(null, email, 'email_signup', ip);
  if (c.error) return Response.json({ error: c.error }, { status: c.status });
  return Response.json({ sent: true, email: maskEmail(email), ...(c.devCode ? { devCode: c.devCode } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
}
