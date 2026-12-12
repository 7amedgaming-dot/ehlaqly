import { NextResponse } from 'next/server';
import { admin } from '@/lib/server/otp';
import { userClient } from '../user';
import { dbMessage, UUID_RE } from '@/lib/server/db-down';

/**
 * Short-lived links to chat photos. { group, ids }: the caller's own booking chat (the database lists what they may
 * see). { report }: a reported photo for a moderator; the database checks the right and logs every look.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const me = await userClient(req);
  if (!me) return NextResponse.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const body = await req.json().catch(() => null) as { group?: string; ids?: unknown[]; report?: number } | null;
  const store = admin().storage.from('booking-chat');
  if (body && typeof body.report === 'number') {
    const r = await me.db.rpc('admin_safety_image', { p_report: body.report });
    if (r.error || typeof r.data !== 'string') return NextResponse.json({ error: dbMessage(r.error, 'مش مسموح.', 'chat image') }, { status: 403 });
    const s = await store.createSignedUrl(r.data, 300);
    return NextResponse.json({ url: s.data?.signedUrl ?? null });
  }
  const ids = (body?.ids ?? []).filter((x): x is number => Number.isSafeInteger(x)).slice(0, 50);
  if (typeof body?.group !== 'string' || !UUID_RE.test(body.group) || !ids.length) return NextResponse.json({ urls: {} });
  const r = await me.db.rpc('booking_chat_images', { p_group: body.group, p_ids: ids });
  if (r.error) return NextResponse.json({ error: dbMessage(r.error, 'مش مسموح.', 'chat images') }, { status: 403 });
  const rows = (r.data ?? []) as { id: number; path: string }[];
  if (!rows.length) return NextResponse.json({ urls: {} });
  const s = await store.createSignedUrls(rows.map((x) => x.path), 3600);
  const byPath = new Map((s.data ?? []).map((x) => [x.path, x.signedUrl]));
  return NextResponse.json({ urls: Object.fromEntries(rows.map((x) => [x.id, byPath.get(x.path) ?? null])) });
}
