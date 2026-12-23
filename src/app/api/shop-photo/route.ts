import { NextResponse } from 'next/server';
import { requestUser } from '@/lib/server/accounts';
import { admin, allow } from '@/lib/server/otp';
import { sniffImage } from '@/lib/image-type';

/**
 * The shop owner uploads a photo of the shop (already shrunk on the phone to a JPEG).
 * The server checks the person signed in owns the shop, then stores it in the public «shop-photos»
 * bucket and returns its link. The Ehlaqly team uploads for a shop that still waits for its owner («draft»). The service key never leaves the server.
 */
export const dynamic = 'force-dynamic';
const MAX = 2 * 1024 * 1024;

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !anon) return NextResponse.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const uid = (await requestUser(req))?.id;
  if (!uid) return NextResponse.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });

  if (!(await allow('photo:' + uid, 3600, 40))) return NextResponse.json({ error: 'رفعت صور كتير. استنى شوية.' }, { status: 429 });

  const form = await req.formData().catch(() => null);
  const draft = String(form?.get('draft') ?? '');
  const shop = draft || String(form?.get('shop') ?? '');
  const file = form?.get('file');
  if (!/^[0-9a-f-]{36}$/.test(shop) || !(file instanceof Blob)) return NextResponse.json({ error: 'الصورة مش مظبوطة.' }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: 'الصورة كبيرة أوي.' }, { status: 413 });
  // the type comes from the file's own bytes; the browser's file.type is whatever the sender wrote
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type) return NextResponse.json({ error: 'ارفع صورة JPG أو PNG.' }, { status: 415 });

  const db = admin();
  let allowed = false;
  if (draft) {
    // asked as the person signed in, so the database checks the team permission and the second step
    const r = await fetch(`${url}/rest/v1/rpc/admin_shop_draft_editable`, { method: 'POST', body: JSON.stringify({ p_draft: draft }),
      headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }).catch(() => null);
    allowed = !!r?.ok && (await r.json().catch(() => false)) === true;
    if (!allowed) return NextResponse.json({ error: 'مش مسموح.' }, { status: 403 });
  }
  // a deleted shop takes no photos (refactor PR 6)
  const { data: s, error: se } = draft ? { data: null, error: null } : await db.from('shops').select('id, owner_id').eq('id', shop).is('deleted_at', null).maybeSingle();
  if (se) return NextResponse.json({ error: 'مقدرناش نوصل للسيرفر دلوقتي. جرّب تاني بعد شوية.' }, { status: 503 });
  // A barber may upload their own profile photo (field «chair»); everything else is the owner's.
  const chair = String(form?.get('chair') ?? '');
  allowed ||= !!s && s.owner_id === uid;
  if (!allowed && s && /^[0-9a-f-]{36}$/.test(chair)) {
    // only a working chair: one taken out of service takes no photos
    const { data: c } = await db.from('chairs').select('id, off_reason').eq('id', chair).eq('shop_id', shop).eq('profile_id', uid).maybeSingle();
    allowed = !!c && c.off_reason !== 'out_of_service';
  }
  if (!allowed) return NextResponse.json({ error: 'صاحب المحل بس اللي يرفع صور.' }, { status: 403 });
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${shop}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const up = await db.storage.from('shop-photos').upload(path, bytes, { contentType: type, upsert: false, cacheControl: '31536000' });
  if (up.error) return NextResponse.json({ error: 'مقدرناش نرفع الصورة. جرّب تاني.' }, { status: 500 });
  return NextResponse.json({ url: db.storage.from('shop-photos').getPublicUrl(path).data.publicUrl });
}
