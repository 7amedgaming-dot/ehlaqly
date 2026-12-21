import { serviceConfigured } from '@/lib/server/service-auth';
import { NextRequest } from 'next/server';
import { requestUser } from '@/lib/server/accounts';
import { admin, allow } from '@/lib/server/otp';
import { finishAccountDeletion, type DeleteResult } from '@/lib/server/account-delete';

/**
 * The management deletes a barber's or a shop owner's account (they can't delete their own).
 * 1. As the admin: admin_delete_account() closes the person's shops (bookings cancelled and customers told, unpaid
 *    plan invoice voided, records kept), unlinks them from other shops' chairs and wipes their personal data.
 *    The database refuses anyone who isn't the admin, the admin's own account and other admin accounts.
 * 2. With the server key: the login is disabled for good and its sign-in address renamed (the phone can make a
 *    new account), then the closed shops' stored photos are removed.
 * Safe to call again: step 1 does nothing the second time, step 2 just repeats.
 */
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !serviceConfigured()) return Response.json({ error: 'مسح الحسابات مش متاح دلوقتي.' }, { status: 503 });
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const db = admin();
  const me = (await requestUser(req))?.id;
  if (!me) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  if (!(await allow('admin-delete:' + me, 3600, 30))) return Response.json({ error: 'محاولات كتير. استنى شوية.' }, { status: 429 });

  let body: { user?: string };
  try { body = await req.json(); } catch { return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 }); }
  const user = String(body.user ?? '');
  if (!UUID.test(user)) return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 });

  // 1. the data, as the admin (the database decides who may)
  const res = await fetch(`${url}/rest/v1/rpc/admin_delete_account`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_user: user }),
  }).catch(() => null);
  if (!res || !res.ok) {
    const e = res ? ((await res.json().catch(() => ({}))) as { code?: string; message?: string; hint?: string }) : {};
    if (e.code === 'P0001' && e.message) return Response.json({ error: e.message, code: e.hint ?? null }, { status: 400 });
    console.error('admin delete account: data step failed', res?.status ?? 'network');
    return Response.json({ error: 'مقدرناش نمسح الحساب. جرّب تاني.' }, { status: 502 });
  }
  const r = (await res.json()) as DeleteResult;

  // 2. the login: blocked for good, the phone freed for a new account; 3. the stored photos
  const done = await finishAccountDeletion(db, user, r);
  if (!done.login) {
    console.error('admin delete account: login step failed');
    return Response.json({ error: 'البيانات اتمسحت، بس الدخول لسه مقفلش. دوس مسح تاني.', partial: true }, { status: 502 });
  }
  if (done.photosLeft) console.error('admin delete account: photo clean-up failed');
  const photosLeft = done.photosLeft;

  return Response.json({ deleted: true, photosLeft, ...r }, { headers: { 'Cache-Control': 'no-store' } });
}
