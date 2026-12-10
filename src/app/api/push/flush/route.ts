import { NextResponse } from 'next/server';
import webpush from 'web-push';
import { admin } from '@/lib/server/otp';
import { fcmOn, fcmSend } from '@/lib/server/fcm';
import { SITE } from '@/lib/site';
import { pushEndpointOk } from '@/lib/push-endpoint';
import { flushSubscriptionPaymentEmails } from '@/lib/server/subscription-payment-mail';
import { flushDueAccountDeletions } from '@/lib/server/account-delete';

/**
 * Sends the notifications outbox (rows the database wrote with notify_user) as real push messages
 * to every phone/browser that allowed notifications. Safe to call any time and by anyone: it only
 * delivers what is already waiting, to its own owner, once. Called every minute by the database
 * (pg_cron + pg_net) and right after a booking or a reply, so messages arrive fast.
 * Settings: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (browsers),
 * FIREBASE_SERVICE_ACCOUNT (the Android app, through Firebase).
 */
export const dynamic = 'force-dynamic';

type Row = { id: number; user_id: string; shop_id: string | null; title: string; body: string; kind: string; url: string | null };
type Sub = { endpoint: string; user_id: string; p256dh: string; auth: string };
type Device = { token: string; user_id: string };

let last = 0;

export async function POST() {
  // anyone may call it, so the whole run (push, payment e-mails, due deletions) goes at most every 2 seconds
  // per server; whatever waits is picked up by the next run (pg_cron calls it every minute)
  if (Date.now() - last < 2000) return NextResponse.json({ sent: 0, busy: true });
  last = Date.now();
  const [response] = await Promise.all([flush(), flushSubscriptionPaymentEmails(), flushDueAccountDeletions()]);
  return response;
}
export async function GET() { return POST(); }

async function flush() {
  // values pasted between hosts can carry quotes, spaces or a trailing newline
  const clean = (v?: string) => v?.trim().replace(/^["']|["']$/g, '').replace(/\\n$/, '').trim() || undefined;
  const pub = clean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY), priv = clean(process.env.VAPID_PRIVATE_KEY);
  const subj = clean(process.env.VAPID_SUBJECT);
  const subject = subj && /^(https:\/\/|mailto:)\S+$/.test(subj) ? subj : SITE;
  const web = !!(pub && priv), fcm = fcmOn();
  if (!web && !fcm) return NextResponse.json({ sent: 0, push: false });
  if (web) webpush.setVapidDetails(subject, pub!, priv!);
  const db = admin();
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const { data: rows } = await db.from('notifications').select('id, user_id, shop_id, title, body, kind, url')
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
  const [{ data: subs }, { data: owned }, { data: devices }] = await Promise.all([
    web ? db.from('push_subs').select('endpoint, user_id, p256dh, auth').in('user_id', users) : Promise.resolve({ data: [] as Sub[] }),
    shopIds.length ? db.from('shops').select('id, owner_id').in('id', shopIds) : Promise.resolve({ data: [] as { id: string; owner_id: string }[] }),
    fcm ? db.from('push_tokens').select('token, user_id').in('user_id', users) : Promise.resolve({ data: [] as Device[] }),
  ]);
  // per-person sound / vibration (Settings); no row = both on
  const { data: setRows } = await db.from('user_settings').select('user_id, prefs').in('user_id', users);
  const feel = new Map(((setRows ?? []) as { user_id: string; prefs: { sound?: boolean; vibrate?: boolean } }[])
    .map((r) => [r.user_id, { quiet: r.prefs?.sound === false, buzz: r.prefs?.vibrate !== false }]));
  const ownerOf = new Map((owned ?? []).map((s: { id: string; owner_id: string }) => [s.id, s.owner_id]));
  const dead: string[] = [], deadTokens: string[] = [];
  let sent = 0;
  const urlOf = (n: Row) => {
    if (n.url?.startsWith('/') && !n.url.startsWith('//')) return n.url;   // the database set where it opens (a ticket, a chat)
    if (n.kind === 'announcement') return '/';
    const forShop = n.shop_id && ownerOf.get(n.shop_id) === n.user_id;
    return forShop ? '/barber' : '/bookings';
  };
  await Promise.all(todo.flatMap((n) => (devices as Device[] ?? []).filter((d) => d.user_id === n.user_id).map(async (d) => {
    const r = await fcmSend(d.token, { title: n.title, body: n.body, url: urlOf(n), tag: `n${n.id}`, high: n.kind === 'bell' });
    if (r === 'ok') sent++;
    else if (r === 'gone') deadTokens.push(d.token);
  })));
  await Promise.all(todo.flatMap((n) => (subs as Sub[] ?? []).filter((s) => s.user_id === n.user_id && pushEndpointOk(s.endpoint)).map(async (s) => {
    const url = urlOf(n);
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: n.title, body: n.body, url, tag: `n${n.id}`, ...(feel.get(n.user_id) ?? {}) }), { TTL: 3600, urgency: n.kind === 'bell' ? 'high' : 'normal' });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) dead.push(s.endpoint);
    }
  })));
  if (dead.length) await db.from('push_subs').delete().in('endpoint', dead);
  if (deadTokens.length) await db.from('push_tokens').delete().in('token', deadTokens);
  return NextResponse.json({ sent });
}
