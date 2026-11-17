import { NextResponse } from 'next/server';
import webpush from 'web-push';
import { admin } from '@/lib/server/otp';

/**
 * Sends the notifications outbox (rows the database wrote with notify_user) as real push messages
 * to every phone/browser that allowed notifications. Safe to call any time and by anyone: it only
 * delivers what is already waiting, to its own owner, once. Called every minute by the database
 * (pg_cron + pg_net) and right after a booking or a reply, so messages arrive fast.
 * Settings: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
 */
export const dynamic = 'force-dynamic';

type Row = { id: number; user_id: string; shop_id: string | null; title: string; body: string; kind: string };
type Sub = { endpoint: string; user_id: string; p256dh: string; auth: string };

let last = 0;

export async function POST() { return flush(); }
export async function GET() { return flush(); }

async function flush() {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return NextResponse.json({ sent: 0, push: false });
  // one run at a time per server, at most every 2 seconds
  if (Date.now() - last < 2000) return NextResponse.json({ sent: 0, busy: true });
  last = Date.now();
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://ehlaqly.vercel.app', pub, priv);
  const db = admin();
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const { data: rows } = await db.from('notifications').select('id, user_id, shop_id, title, body, kind')
    .is('sent_at', null).gte('created_at', since).order('id').limit(200);
  if (!rows?.length) return NextResponse.json({ sent: 0 });
  // claim them first so two runs never send the same message
  const ids = (rows as Row[]).map((r) => r.id);
  const { data: claimed } = await db.from('notifications').update({ sent_at: new Date().toISOString() })
    .in('id', ids).is('sent_at', null).select('id');
  const mine = new Set((claimed ?? []).map((c: { id: number }) => c.id));
  const todo = (rows as Row[]).filter((r) => mine.has(r.id));
  if (!todo.length) return NextResponse.json({ sent: 0 });

  const users = [...new Set(todo.map((r) => r.user_id))];
  const shopIds = [...new Set(todo.map((r) => r.shop_id).filter(Boolean))] as string[];
  const [{ data: subs }, { data: owned }] = await Promise.all([
    db.from('push_subs').select('endpoint, user_id, p256dh, auth').in('user_id', users),
    shopIds.length ? db.from('shops').select('id, owner_id').in('id', shopIds) : Promise.resolve({ data: [] as { id: string; owner_id: string }[] }),
  ]);
  const ownerOf = new Map((owned ?? []).map((s: { id: string; owner_id: string }) => [s.id, s.owner_id]));
  const dead: string[] = [];
  let sent = 0;
  await Promise.all(todo.flatMap((n) => (subs as Sub[] ?? []).filter((s) => s.user_id === n.user_id).map(async (s) => {
    const forShop = n.shop_id && ownerOf.get(n.shop_id) === n.user_id;
    const home = /البيت|عرض|رسالة|اختار عرضك/.test(n.title);
    const url = forShop ? '/barber' : home ? '/visit' : '/bookings';
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: n.title, body: n.body, url, tag: `n${n.id}` }), { TTL: 3600, urgency: n.kind === 'bell' ? 'high' : 'normal' });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) dead.push(s.endpoint);
    }
  })));
  if (dead.length) await db.from('push_subs').delete().in('endpoint', dead);
  return NextResponse.json({ sent });
}
