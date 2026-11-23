import { NextRequest } from 'next/server';
import { admin, allow } from '@/lib/server/otp';

/**
 * A customer deletes their own account (#18).
 * 1. As the person: delete_my_account() wipes their personal data and cancels live bookings. The database refuses
 *    barbers, shop owners and admins (their deletion goes through the management dashboard).
 * 2. With the server key: the login is disabled for good, its sign-in address is renamed so the phone number can
 *    make a new account, and every session ends.
 * Safe to call again: step 1 does nothing the second time, step 2 just repeats.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ error: 'مسح الحساب مش متاح دلوقتي. جرّب بعدين.' }, { status: 503 });
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const db = admin();
  const { data } = await db.auth.getUser(token);
  const uid = data.user?.id;
  if (!uid) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  if (!(await allow('delete-account:' + uid, 3600, 5))) return Response.json({ error: 'محاولات كتير. استنى شوية.' }, { status: 429 });

  // 1. the data, as the person (the database decides who may)
  const res = await fetch(`${url}/rest/v1/rpc/delete_my_account`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
  }).catch(() => null);
  if (!res || !res.ok) {
    const e = res ? ((await res.json().catch(() => ({}))) as { code?: string; message?: string }) : {};
    if (e.code === 'P0001' && e.message) return Response.json({ error: e.message }, { status: 400 });
    console.error('delete account: data step failed', res?.status ?? 'network');
    return Response.json({ error: 'مقدرناش نمسح الحساب. جرّب تاني.' }, { status: 502 });
  }

  // 2. the login: blocked for good, the phone freed for a new account, every session ended
  const { error } = await db.auth.admin.updateUserById(uid, {
    email: `deleted-${uid}@deleted.ehlaqly.app`, email_confirm: true, ban_duration: '876000h',
    user_metadata: { name: null, phone: null, role: null, deleted: true },
  });
  if (error) {
    console.error('delete account: login step failed');
    return Response.json({ error: 'اتمسحت بياناتك، بس الدخول لسه مقفلش. جرّب تاني أو كلّم الدعم.' }, { status: 502 });
  }
  await db.auth.admin.signOut(token, 'global').catch(() => {});
  return Response.json({ deleted: true }, { headers: { 'Cache-Control': 'no-store' } });
}
