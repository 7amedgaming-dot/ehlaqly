import { admin, allow, clientIp } from '@/lib/server/otp';
import { deliver, emailOk, issueMailCode, mailOn, maskEmail, normEmail } from '@/lib/server/mail';
import { emailOwner, loginOwner } from '@/lib/server/accounts';
import { NEED_TERMS, TERMS_VERSION, acceptedTerms } from '@/lib/terms';

/**
 * E-mail sign-up, step 1: { name, email, password, role } → the account is made unconfirmed and a
 * 6-digit code is e-mailed (Resend). Step 2 is /api/email-account/confirm.
 *   { email, resend: true } → a new code for an account that isn't confirmed yet.
 * An address that already has an account gets the same answer as a new one (R9.2: nobody can probe
 * addresses); the mail sent to it says it already has an account and how to sign in. An unconfirmed
 * one can be started again (a new code); its password is set only in step 2, by the person who gets the code.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!mailOn()) return Response.json({ error: 'التسجيل بالإيميل لسه مش متاح.' }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { name?: string; email?: string; password?: string; role?: string; resend?: boolean; phone?: string; accept?: boolean };
  const email = normEmail(String(body.email ?? ''));
  const ip = clientIp(req.headers);
  if (!emailOk(email) || /@(phone|demo)\.ehlaqly\.app$/.test(email)) return Response.json({ error: 'الإيميل مش مظبوط.' }, { status: 400 });
  if (!(await allow('email-signup:' + ip, 3600, 10))) return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });

  if (!body.resend && !acceptedTerms(body)) return Response.json({ error: NEED_TERMS, terms: true }, { status: 400 });   // R9.8

  const db = admin();
  const uid = await emailOwner(email).catch(() => null);
  const existing = uid ? (await db.auth.admin.getUserById(uid)).data.user : null;
  // Already an account: a confirmed e-mail account, or the address linked to a phone account in «حسابي»
  // (that account signs in with it, never a second account). Same answer as a new sign-up; the mail says so.
  if (existing?.email_confirmed_at || (!uid && (await loginOwner(email).catch(() => null)))) {
    if (await allow('email-exists:' + email, 3600, 2)) await deliver(email, 'عندك حساب في احلقلي بالفعل',
      ['حد (غالبًا إنت) حاول يعمل حساب جديد في احلقلي بالإيميل ده، بس الإيميل ده عليه حساب بالفعل.',
        'ادخل بالإيميل وكلمة السر من صفحة الدخول. لو نسيت كلمة السر، اختار «نسيت كلمة السر؟».',
        'لو مش إنت، تجاهل الرسالة دي ومحدش هيقدر يدخل حسابك.'].join('\n')).catch(() => console.error('email signup: notice failed'));
    return Response.json({ sent: true, email: maskEmail(email) });
  }

  if (!body.resend) {
    const name = String(body.name ?? '').trim().slice(0, 60);
    const password = String(body.password ?? '');
    const role = body.role === 'barber' ? 'barber' : 'customer';
    if (name.length < 2) return Response.json({ error: 'اكتب اسمك.' }, { status: 400 });
    if (password.length < 6 || password.length > 72) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });
    // the phone goes on the profile when the address is confirmed (not confirmed itself: no phone code yet)
    const phone = String(body.phone ?? '').trim();
    if (phone && !/^01[0125]\d{8}$/.test(phone) && !/^\+[1-9]\d{7,14}$/.test(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
    const meta = { name, role, phone, terms_version: TERMS_VERSION };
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
