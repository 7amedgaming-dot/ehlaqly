import { admin, allow, clientIp } from '@/lib/server/otp';
import { PW_MAX, PW_MIN } from '@/lib/password';
import { checkMailCode, emailOk, normEmail } from '@/lib/server/mail';
import { emailOwner, passwordGrant, tokenHeaders } from '@/lib/server/accounts';

/**
 * E-mail sign-up, step 2: { email, code, password } → the address is confirmed, the profile made,
 * the password set to the one typed here, and this device signed in. If signing in still fails, the
 * address stays confirmed (answer { confirmed: true }: sign in with the password).
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return Response.json({ error: 'مش متاح دلوقتي.' }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { email?: string; code?: string; password?: string };
  const email = normEmail(String(body.email ?? ''));
  if (!emailOk(email)) return Response.json({ error: 'الإيميل مش مظبوط.' }, { status: 400 });

  const password = String(body.password ?? '');
  if (password.length < PW_MIN || password.length > PW_MAX) return Response.json({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, { status: 400 });
  if (!(await allow(`email-signup-check-ip:${clientIp(req.headers)}`, 900, 30))) {
    return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });
  }
  const c = await checkMailCode(null, 'email_signup', String(body.code ?? ''), clientIp(req.headers), email);
  if (c.error || c.email !== email) return Response.json({ error: c.error ?? 'الكود مش مظبوط.', code: true }, { status: 400 });
  const uid = await emailOwner(email).catch(() => null);
  if (!uid) return Response.json({ error: 'اطلب كود جديد.', code: true }, { status: 400 });

  // The code proves the address, so the password typed with it is the account's password
  // (step 1 never changes the password of a sign-up someone already started).
  const db = admin();
  const current = await db.auth.admin.getUserById(uid);
  if (current.error || !current.data.user || current.data.user.email_confirmed_at) {
    return Response.json({ error: 'اطلب كود جديد.', code: true }, { status: 400 });
  }
  const { data: u, error } = await db.auth.admin.updateUserById(uid, { email_confirm: true, password });
  if (error || !u.user) { console.error('email confirm failed'); return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 502 }); }

  const s = await passwordGrant(email, password, clientIp(req.headers));
  if (typeof s === 'string') return Response.json({ confirmed: true });

  // the profile, as the person themself (role stays customer; a barber becomes one by registering a shop)
  const name = String((u.user.user_metadata as { name?: string })?.name ?? '').trim();
  await fetch(`${url}/rest/v1/rpc/ensure_profile`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_name: name.length >= 2 ? name : 'عميل جديد', p_phone: String((u.user.user_metadata as { phone?: string })?.phone ?? '') }),
  }).catch(() => null);
  // the terms accepted in step 1 (R9.8)
  const terms = String((u.user.user_metadata as { terms_version?: string })?.terms_version ?? '');
  if (/^\d{4}-\d{2}$/.test(terms)) await db.from('profiles').update({ terms_version: terms, terms_accepted_at: new Date().toISOString() }).eq('id', uid);
  return Response.json(s, { headers: tokenHeaders });
}
