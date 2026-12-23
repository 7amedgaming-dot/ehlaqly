import { serviceConfigured } from '@/lib/server/service-auth';
import { NextRequest } from 'next/server';
import { requestUser } from '@/lib/server/accounts';
import { admin, allow } from '@/lib/server/otp';
import { draftFolders, removeShopPhotos } from '@/lib/server/account-delete';

/**
 * The management deletes a shop for good (owner's decision, 2026-12-08).
 * 1. As the admin: admin_purge_shop() checks the permission and a fresh 2FA code, tells
 *    customers with a live booking, logs it, then deletes the shop with everything on it. The owner's account stays.
 * 2. With the server key: the shop's stored photos are removed.
 */
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !serviceConfigured()) return Response.json({ error: 'مسح المحلات مش متاح دلوقتي.' }, { status: 503 });
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const db = admin();
  const me = (await requestUser(req))?.id;
  if (!me) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  if (!(await allow('admin-purge:' + me, 3600, 30))) return Response.json({ error: 'محاولات كتير. استنى شوية.' }, { status: 429 });

  let body: { shop?: string };
  try { body = await req.json(); } catch { return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 }); }
  const shop = String(body.shop ?? '');
  if (!UUID.test(shop)) return Response.json({ error: 'طلب مش مظبوط.' }, { status: 400 });

  const drafts = await draftFolders(db, [shop]);   // read first: the purge cuts the link
  const res = await fetch(`${url}/rest/v1/rpc/admin_purge_shop`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_shop: shop }),
  }).catch(() => null);
  if (!res || !res.ok) {
    const e = res ? ((await res.json().catch(() => ({}))) as { code?: string; message?: string; hint?: string }) : {};
    if (e.code === 'P0001' && e.message) return Response.json({ error: e.message, code: e.hint ?? null }, { status: 400 });
    console.error('admin purge shop: data step failed', res?.status ?? 'network');
    return Response.json({ error: 'مقدرناش نمسح المحل. جرّب تاني.' }, { status: 502 });
  }
  const r = (await res.json()) as { id: string; name: string; bookings_cancelled: number };
  const photosLeft = !(await removeShopPhotos(db, [shop, ...drafts]));
  if (photosLeft) console.error('admin purge shop: photo clean-up failed');
  return Response.json({ deleted: true, photosLeft, ...r }, { headers: { 'Cache-Control': 'no-store' } });
}
