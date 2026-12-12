import { NextResponse } from 'next/server';
import { admin, allow } from '@/lib/server/otp';
import { sniffImage } from '@/lib/image-type';
import { userClient } from '../user';
import { dbMessage } from '@/lib/server/db-down';

/**
 * A photo in a booking's chat. The phone shrinks it first; here the caller must be one side of an open chat
 * (asked as the caller, so the database rules decide), the type comes from the file's bytes, and it goes to the
 * private «booking-chat» bucket. Then the message is sent as the caller; if that fails the photo is removed.
 */
export const dynamic = 'force-dynamic';
const MAX = 2 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function POST(req: Request) {
  const me = await userClient(req);
  if (!me) return NextResponse.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  if (!(await allow('chat-photo:' + me.uid, 600, 10))) return NextResponse.json({ error: 'بعت صور كتير. استنى شوية وجرّب تاني.' }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const group = String(form?.get('group') ?? ''), client = String(form?.get('client') ?? '');
  const file = form?.get('file');
  if (!UUID.test(group) || !UUID.test(client) || !(file instanceof Blob)) return NextResponse.json({ error: 'الصورة مش مظبوطة.' }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: 'الصورة كبيرة أوي.' }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type) return NextResponse.json({ error: 'ابعت صورة JPG أو PNG أو WebP.' }, { status: 415 });

  const head = await me.db.rpc('booking_chat_head', { p_group: group });
  if (head.error || !head.data?.open) return NextResponse.json({ error: dbMessage(head.error, 'رسايل الحجز اتقفلت.', 'chat image head') }, { status: 403 });

  const path = `${group}/${crypto.randomUUID()}.${type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'}`;
  const store = admin().storage.from('booking-chat');
  const up = await store.upload(path, bytes, { contentType: type, upsert: false });
  if (up.error) return NextResponse.json({ error: 'مقدرناش نرفع الصورة. جرّب تاني.' }, { status: 500 });
  const sent = await me.db.rpc('booking_chat_send', { p_group: group, p_client: client, p_kind: 'image', p_image: path });
  if (sent.error) {
    await store.remove([path]);
    return NextResponse.json({ error: dbMessage(sent.error, 'مقدرناش نبعت الصورة. جرّب تاني.', 'chat image send'),
      code: sent.error.code === 'P0001' ? sent.error.hint : null }, { status: 400 });
  }
  return NextResponse.json({ id: sent.data });
}
