import 'server-only';
/**
 * Delivers the notifications outbox (rows notify_user wrote) to every device of their owner. Server only.
 * The database claims the rows (push_claim) and is told the outcome after sending (push_finish):
 * a row is marked sent only when at least one device took it, or its owner has no device at all.
 * When every device failed it stays unsent and the next run tries again; push_finish gives up after 5 tries,
 * and push_claim skips rows older than 30 minutes. Every failure is logged.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export type PushRow = { id: number; user_id: string; shop_id: string | null; title: string; body: string; kind: string; url: string | null };
export type WebSub = { endpoint: string; user_id: string; p256dh: string; auth: string };
export type Device = { token: string; user_id: string };
type WebMessage = { title: string; body: string; url: string; tag: string; quiet?: boolean; buzz?: boolean };
type FcmMessage = { title: string; body: string; url: string; tag: string; high: boolean };

export type FlushDeps = {
  web: boolean;
  fcm: boolean;
  claim(): Promise<PushRow[]>;
  finish(sent: number[], failed: number[]): Promise<void>;
  /** Announcements a device took: numbers for the admin only, so a failure here never affects delivery. */
  reached(ids: number[]): Promise<void>;
  lookup(users: string[], shops: string[]): Promise<{
    subs: WebSub[]; devices: Device[]; owners: Map<string, string>; feel: Map<string, { quiet: boolean; buzz: boolean }>; errors: string[];
  }>;
  /** Resolves on success; throws an error with `statusCode` on failure. */
  sendWeb(sub: WebSub, m: WebMessage, urgent: boolean): Promise<void>;
  sendFcm(token: string, m: FcmMessage): Promise<'ok' | 'gone' | 'fail'>;
  endpointOk(endpoint: string): boolean;
  prune(deadSubs: string[], deadTokens: string[]): Promise<void>;
  log(message: string): void;
};

type FlushResult = { sent: number; failed: number; retry: number; errors: number };

const hostOf = (endpoint: string) => { try { return new URL(endpoint).host; } catch { return 'bad-endpoint'; } };

export async function flushNotifications(d: FlushDeps): Promise<FlushResult> {
  const result: FlushResult = { sent: 0, failed: 0, retry: 0, errors: 0 };
  let todo: PushRow[];
  try { todo = await d.claim(); } catch (e) { d.log(`push flush: claim failed: ${(e as Error).message}`); result.errors++; return result; }
  if (!todo.length) return result;

  const users = [...new Set(todo.map((r) => r.user_id))];
  const shopIds = [...new Set(todo.map((r) => r.shop_id).filter(Boolean))] as string[];
  const found = await d.lookup(users, shopIds);
  for (const e of found.errors) { d.log(`push flush: ${e}`); result.errors++; }
  if (found.errors.length) {
    // without the device lists nothing can be judged: the claimed rows stay unsent for the next run
    result.retry = todo.length;
    return result;
  }

  const urlOf = (n: PushRow) => {
    if (n.url?.startsWith('/') && !n.url.startsWith('//')) return n.url;   // the database set where it opens (a ticket, a chat)
    if (n.kind === 'announcement') return '/';
    return n.shop_id && found.owners.get(n.shop_id) === n.user_id ? '/barber' : '/bookings';
  };
  const deadSubs: string[] = [], deadTokens: string[] = [];
  const ok = new Map<number, number>(), tried = new Map<number, number>();
  const count = (m: Map<number, number>, id: number) => m.set(id, (m.get(id) ?? 0) + 1);

  await Promise.all(todo.flatMap((n) => [
    ...(d.fcm ? found.devices : []).filter((x) => x.user_id === n.user_id).map(async (x) => {
      count(tried, n.id);
      const r = await d.sendFcm(x.token, { title: n.title, body: n.body, url: urlOf(n), tag: `n${n.id}`, high: n.kind === 'bell' });
      if (r === 'ok') count(ok, n.id);
      else if (r === 'gone') deadTokens.push(x.token);
      else d.log(`push flush: fcm send failed (notification ${n.id})`);
    }),
    ...(d.web ? found.subs : []).filter((s) => s.user_id === n.user_id && d.endpointOk(s.endpoint)).map(async (s) => {
      count(tried, n.id);
      try {
        await d.sendWeb(s, { title: n.title, body: n.body, url: urlOf(n), tag: `n${n.id}`, ...(found.feel.get(n.user_id) ?? {}) }, n.kind === 'bell');
        count(ok, n.id);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) deadSubs.push(s.endpoint);
        else d.log(`push flush: web push failed: status ${code ?? 'none'}, host ${hostOf(s.endpoint)} (notification ${n.id})`);
      }
    }),
  ]));

  // every device of the person turned out expired: nothing is left to deliver to
  const allGone = (n: PushRow) =>
    (d.fcm ? found.devices : []).filter((x) => x.user_id === n.user_id).every((x) => deadTokens.includes(x.token))
    && (d.web ? found.subs : []).filter((s) => s.user_id === n.user_id && d.endpointOk(s.endpoint)).every((s) => deadSubs.includes(s.endpoint));
  const sent: number[] = [], failed: number[] = [];
  for (const n of todo) {
    // delivered to a device, or nothing to deliver to: done; otherwise the next run tries again
    if ((ok.get(n.id) ?? 0) > 0 || (tried.get(n.id) ?? 0) === 0 || allGone(n)) sent.push(n.id);
    else failed.push(n.id);
  }

  try { await d.prune(deadSubs, deadTokens); } catch (e) { d.log(`push flush: prune failed: ${(e as Error).message}`); result.errors++; }
  try { await d.finish(sent, failed); } catch (e) { d.log(`push flush: finish failed: ${(e as Error).message}`); result.errors++; }
  const reached = todo.filter((n) => n.kind === 'announcement' && (ok.get(n.id) ?? 0) > 0).map((n) => n.id);
  if (reached.length) {
    try { await d.reached(reached); } catch (e) { d.log(`push flush: reached failed: ${(e as Error).message}`); result.errors++; }
  }
  result.sent = [...ok.values()].reduce((a, b) => a + b, 0);
  result.failed = failed.length;
  return result;
}

/** True when the request carries the CRON_SECRET (compared in constant time). */
export function cronSecretOk(given: string | null, secret: string | undefined): boolean {
  if (!secret || !given) return false;
  const a = createHash('sha256').update(given).digest(), b = createHash('sha256').update(secret).digest();
  return timingSafeEqual(a, b);
}
