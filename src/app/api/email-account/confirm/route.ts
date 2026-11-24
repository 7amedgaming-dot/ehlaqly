import { admin } from '@/lib/server/otp';
import { checkMailCode, emailOk, normEmail } from '@/lib/server/mail';
import { emailOwner, passwordGrant, tokenHeaders } from '@/lib/server/accounts';

/**
 * E-mail sign-up, step 2: { email, code, password } → the address is confirmed, the profile made,
 * and this device signed in. A wrong password after a right code still confirms the address
 * (answer { confirmed: true }: sign in with the password).
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return Response.json({ error: 'مش متاح دلوقتي.' }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { email?: string; code?: string; password?: string };
  const email = normEmail(String(body.email ?? ''));
  if (!emailOk(email)) return Response.json({ error: 'الإيميل مش مظبوط.' }, { status: 400 });

  const c = await checkMailCode(null, 'email_signup', String(body.code ?? ''), email);
  if (c.error || c.email !== email) return Response.json({ error: c.error ?? 'الكود مش مظبوط.', code: true }, { status: 400 });
  const uid = await emailOwner(email).catch(() => null);
  if (!uid) return Response.json({ error: 'اطلب كود جديد.', code: true }, { status: 400 });

  const db = admin();
  const { data: u, error } = await db.auth.admin.updateUserById(uid, { email_confirm: true });
  if (error || !u.user) { console.error('email confirm failed'); return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 502 }); }

  const s = await passwordGrant(email, String(body.password ?? ''));
  if (typeof s === 'string') return Response.json({ confirmed: true });

  // the profile, as the person themself (role stays customer; a barber becomes one by registering a shop)
  const name = String((u.user.user_metadata as { name?: string })?.name ?? '').trim();
  await fetch(`${url}/rest/v1/rpc/ensure_profile`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_name: name.length >= 2 ? name : 'عميل جديد', p_phone: String((u.user.user_metadata as { phone?: string })?.phone ?? '') }),
  }).catch(() => null);
  return Response.json(s, { headers: tokenHeaders });
}
