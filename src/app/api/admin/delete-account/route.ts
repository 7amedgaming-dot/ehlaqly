import { NextRequest } from 'next/server';
import { admin, allow } from '@/lib/server/otp';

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
const BUCKET = 'shop-photos';

type Result = { already: boolean; shops: string[]; photos: string[]; bookings_cancelled?: number; invoices_voided?: number; team_unlinked?: number; chairs_unlinked?: number };

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ error: 'مسح الحسابات مش متاح دلوقتي.' }, { status: 503 });
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const db = admin();
  const { data } = await db.auth.getUser(token);
  const me = data.user?.id;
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
  const r = (await res.json()) as Result;

  // 2. the login: blocked for good, the phone freed for a new account
  const { error } = await db.auth.admin.updateUserById(user, {
    email: `deleted-${user}@deleted.ehlaqly.app`, email_confirm: true, ban_duration: '876000h',
    user_metadata: { name: null, phone: null, role: null, deleted: true },
  });
  if (error) {
    console.error('admin delete account: login step failed');
    return Response.json({ error: 'البيانات اتمسحت، بس الدخول لسه مقفلش. دوس مسح تاني.', partial: true }, { status: 502 });
  }

  // 3. stored photos of the closed shops (everything under <shop id>/) and the person's barber photo elsewhere
  let photosLeft = false;
  try {
    const paths: string[] = [];
    for (const shop of r.shops ?? []) {
      for (let page = 0; page < 20; page++) {
        const { data: files, error: le } = await db.storage.from(BUCKET).list(shop, { limit: 100, offset: page * 100 });
        if (le) throw le;
        paths.push(...(files ?? []).map((f) => `${shop}/${f.name}`));
        if (!files || files.length < 100) break;
      }
    }
    for (const link of r.photos ?? []) {
      const p = link.split(`/object/public/${BUCKET}/`)[1];
      if (p && !paths.includes(p)) paths.push(decodeURIComponent(p));
    }
    for (let i = 0; i < paths.length; i += 100) {
      const { error: re } = await db.storage.from(BUCKET).remove(paths.slice(i, i + 100));
      if (re) throw re;
    }
  } catch {
    console.error('admin delete account: photo clean-up failed');
    photosLeft = true;
  }

  return Response.json({ deleted: true, photosLeft, ...r }, { headers: { 'Cache-Control': 'no-store' } });
}
