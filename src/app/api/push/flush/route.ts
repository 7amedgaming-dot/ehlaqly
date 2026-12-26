import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import webpush from 'web-push';
import { logLine } from '@/lib/server/db-down';
import { admin } from '@/lib/server/otp';
import { fcmOn, fcmSend, PUSH_TIMEOUT_MS } from '@/lib/server/fcm';
import { SITE } from '@/lib/site';
import { pushEndpointOk } from '@/lib/push-endpoint';
import { flushSubscriptionPaymentEmails } from '@/lib/server/subscription-payment-mail';
import { flushDueAccountDeletions } from '@/lib/server/account-delete';
import { flushShopWelcomes } from '@/lib/server/welcome-whatsapp';
import { cronSecretOk, flushNotifications, type Device, type PushRow, type WebSub } from '@/lib/server/push-flush';

/**
 * Sends the notifications outbox (rows the database wrote with notify_user) as real push messages
 * to every phone/browser that allowed notifications, then the payment e-mails, due account deletions and WhatsApp welcomes.
 * Only the database calls it: pg_cron every minute and a trigger right after new notifications, both with
 * the `x-cron-secret` header (Vault secret `cron_secret` = Railway variable CRON_SECRET). Anything else gets 401.
 * Settings: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (browsers),
 * FIREBASE_SERVICE_ACCOUNT (the Android app, through Firebase), CRON_SECRET.
 */
export const dynamic = 'force-dynamic';

let last = 0;
const CRON_MONITOR = {
  schedule: { type: 'crontab' as const, value: '* * * * *' },
  checkinMargin: 5, maxRuntime: 1, timezone: 'Africa/Cairo', failureIssueThreshold: 1, recoveryThreshold: 1,
};

export async function POST(req: Request) {
  if (!cronSecretOk(req.headers.get('x-cron-secret'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  // Only pg_cron's own every-minute call counts (20261215233000_push_cron_source.sql marks it): new notifications call
  // this route too, and would hide a stopped cron. Sentry opens an issue (and e-mails) after 5 minutes without one.
  if (req.headers.get('x-push-source') === 'cron') {
    Sentry.captureCheckIn({ monitorSlug: 'database-cron', status: 'ok' }, CRON_MONITOR);
  }
  // the whole run goes at most every 2 seconds per server; whatever waits is picked up by the next run
  if (Date.now() - last < 2000) return NextResponse.json({ sent: 0, busy: true });
  last = Date.now();
  const [response] = await Promise.all([flush(), flushSubscriptionPaymentEmails(), flushDueAccountDeletions(), flushShopWelcomes()]);
  return response;
}
export async function GET(req: Request) { return POST(req); }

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

  const result = await flushNotifications({
    web, fcm,
    async claim() {
      const { data, error } = await db.rpc('push_claim', { p_limit: 200 });
      if (error) throw new Error(error.message);
      return (data ?? []) as PushRow[];
    },
    async finish(sent, failed) {
      if (!sent.length && !failed.length) return;
      const { error } = await db.rpc('push_finish', { p_sent: sent, p_failed: failed });
      if (error) throw new Error(error.message);
    },
    async reached(ids) {
      const { error } = await db.rpc('push_reached', { p_ids: ids });
      if (error) throw new Error(error.message);
    },
    async lookup(users, shops) {
      const none = { data: [], error: null };
      const [s, o, t, u] = await Promise.all([
        web ? db.from('push_subs').select('endpoint, user_id, p256dh, auth').in('user_id', users) : Promise.resolve(none),
        shops.length ? db.from('shops').select('id, owner_id').in('id', shops) : Promise.resolve(none),
        fcm ? db.from('push_tokens').select('token, user_id').in('user_id', users) : Promise.resolve(none),
        // per-person sound / vibration (Settings); no row = both on
        db.from('user_settings').select('user_id, prefs').in('user_id', users),
      ]);
      const errors = ([['push_subs', s.error], ['shops', o.error], ['push_tokens', t.error], ['user_settings', u.error]] as const)
        .filter(([, e]) => e).map(([name, e]) => `select ${name} failed: ${e!.message}`);
      return {
        subs: (s.data ?? []) as WebSub[],
        devices: (t.data ?? []) as Device[],
        owners: new Map(((o.data ?? []) as { id: string; owner_id: string }[]).map((x) => [x.id, x.owner_id])),
        feel: new Map(((u.data ?? []) as { user_id: string; prefs: { sound?: boolean; vibrate?: boolean } | null }[])
          .map((r) => [r.user_id, { quiet: r.prefs?.sound === false, buzz: r.prefs?.vibrate !== false }])),
        errors,
      };
    },
    async sendWeb(sub, m, urgent) {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(m), { TTL: 3600, urgency: urgent ? 'high' : 'normal', timeout: PUSH_TIMEOUT_MS });
    },
    sendFcm: fcmSend,
    endpointOk: pushEndpointOk,
    async prune(deadSubs, deadTokens) {
      if (deadSubs.length) await db.from('push_subs').delete().in('endpoint', deadSubs);
      if (deadTokens.length) await db.from('push_tokens').delete().in('token', deadTokens);
    },
    log: (m) => console.error(logLine(m)),
  });
  return NextResponse.json(result);
}
