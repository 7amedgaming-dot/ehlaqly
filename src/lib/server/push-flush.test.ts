import { describe, expect, it } from 'vitest';
import { cronSecretOk, flushNotifications, type FlushDeps, type PushRow } from './push-flush';

const row = (id: number, user = 'u1'): PushRow => ({ id, user_id: user, shop_id: null, title: 't', body: 'b', kind: 'bell', url: null });

function deps(over: Partial<FlushDeps> & { rows?: PushRow[] } = {}) {
  const logs: string[] = [];
  const finished: { sent: number[]; failed: number[] }[] = [];
  const reached: number[][] = [];
  const pruned: { subs: string[]; tokens: string[] }[] = [];
  const d: FlushDeps = {
    web: true, fcm: true,
    claim: async () => over.rows ?? [row(1)],
    finish: async (sent, failed) => { finished.push({ sent, failed }); },
    reached: async (ids) => { reached.push(ids); },
    lookup: async () => ({
      subs: [{ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', user_id: 'u1', p256dh: 'k', auth: 'a' }],
      devices: [{ token: 'tok1', user_id: 'u1' }],
      owners: new Map(), feel: new Map(), errors: [],
    }),
    sendWeb: async () => { throw Object.assign(new Error('boom'), { statusCode: 500 }); },
    sendFcm: async () => 'fail',
    endpointOk: () => true,
    prune: async (subs, tokens) => { pruned.push({ subs, tokens }); },
    log: (m) => logs.push(m),
    ...over,
  };
  return { d, logs, finished, reached, pruned };
}

describe('flushNotifications (refactor PR 4)', () => {
  it('keeps a notification unsent when every device failed, and logs each failure', async () => {
    const { d, logs, finished } = deps();
    const r = await flushNotifications(d);
    expect(finished).toEqual([{ sent: [], failed: [1] }]);
    expect(r).toMatchObject({ sent: 0, failed: 1 });
    expect(logs.some((l) => l.includes('web push failed: status 500, host fcm.googleapis.com'))).toBe(true);
    expect(logs.some((l) => l.includes('fcm send failed'))).toBe(true);
  });

  it('marks it sent when one device took it', async () => {
    const { d, finished } = deps({ sendFcm: async () => 'ok' });
    expect(await flushNotifications(d)).toMatchObject({ sent: 1, failed: 0 });
    expect(finished).toEqual([{ sent: [1], failed: [] }]);
  });

  it('marks it sent when the person has no device, or every device expired (and prunes those)', async () => {
    const none = deps({ lookup: async () => ({ subs: [], devices: [], owners: new Map(), feel: new Map(), errors: [] }) });
    await flushNotifications(none.d);
    expect(none.finished).toEqual([{ sent: [1], failed: [] }]);
    const gone = deps({ sendFcm: async () => 'gone', sendWeb: async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); } });
    await flushNotifications(gone.d);
    expect(gone.finished).toEqual([{ sent: [1], failed: [] }]);
    expect(gone.pruned).toEqual([{ subs: ['https://fcm.googleapis.com/fcm/send/abc'], tokens: ['tok1'] }]);
  });

  it('logs a failed device lookup and leaves the rows for the next run', async () => {
    const { d, logs, finished } = deps({ lookup: async () => ({ subs: [], devices: [], owners: new Map(), feel: new Map(), errors: ['select push_subs failed: down'] }) });
    expect(await flushNotifications(d)).toMatchObject({ errors: 1, retry: 1 });
    expect(finished).toEqual([]);
    expect(logs).toEqual(['push flush: select push_subs failed: down']);
  });

  it('records only the announcements a device took, and a failure there never changes delivery', async () => {
    const news = (id: number, user: string): PushRow => ({ ...row(id, user), kind: 'announcement' });
    const rows = [news(1, 'u1'), news(2, 'no-device'), row(3)];
    const { d, finished, reached } = deps({ rows, sendFcm: async () => 'ok' });
    await flushNotifications(d);
    expect(reached).toEqual([[1]]);
    expect(finished).toEqual([{ sent: [1, 2, 3], failed: [] }]);
    const down = deps({ rows, sendFcm: async () => 'ok', reached: async () => { throw new Error('missing'); } });
    expect(await flushNotifications(down.d)).toMatchObject({ failed: 0, errors: 1 });
    expect(down.finished).toEqual([{ sent: [1, 2, 3], failed: [] }]);
    expect(down.logs).toContain('push flush: reached failed: missing');
  });

  it('logs a failed claim', async () => {
    const { d, logs } = deps({ claim: async () => { throw new Error('db down'); } });
    expect(await flushNotifications(d)).toMatchObject({ errors: 1 });
    expect(logs).toEqual(['push flush: claim failed: db down']);
  });
});

describe('cronSecretOk', () => {
  it('needs the exact secret, and a configured one', () => {
    expect(cronSecretOk('s3cret', 's3cret')).toBe(true);
    expect(cronSecretOk('wrong', 's3cret')).toBe(false);
    expect(cronSecretOk(null, 's3cret')).toBe(false);
    expect(cronSecretOk('', '')).toBe(false);
    expect(cronSecretOk('x', undefined)).toBe(false);
  });
});
