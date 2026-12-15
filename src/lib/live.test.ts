import { describe, expect, it, vi } from 'vitest';
import { listen } from './live';

function fakeClient(uid: string | null = 'u1') {
  const channels: { name: string; filter?: Record<string, string>; cb?: () => void; removed: boolean }[] = [];
  const client = {
    channel(name: string) {
      const c = { name, removed: false } as (typeof channels)[number];
      channels.push(c);
      const api = {
        on(_t: 'postgres_changes', filter: Record<string, string>, cb: () => void) { c.filter = filter; c.cb = cb; return api; },
        subscribe(status?: (s: string) => void) { status?.('SUBSCRIBED'); return api; },
        _c: c,
      };
      return api;
    },
    removeChannel(api: { _c: (typeof channels)[number] }) { api._c.removed = true; },
    auth: { getSession: async () => ({ data: { session: uid ? { user: { id: uid } } : null } }) },
  };
  return { client, channels };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('shared realtime channels', () => {
  it('two listeners of the same thing share one channel, closed with the last one', async () => {
    const { client, channels } = fakeClient();
    const a = vi.fn(), b = vi.fn();
    const stopA = listen({ table: 'mine' }, a, client as never);
    const stopB = listen({ table: 'mine' }, b, client as never);
    await tick();
    expect(channels).toHaveLength(1);
    expect(channels[0].filter).toMatchObject({ table: 'notifications', filter: 'user_id=eq.u1' });
    a.mockClear(); b.mockClear();
    channels[0].cb!();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    stopA();
    expect(channels[0].removed).toBe(false);
    stopB();
    expect(channels[0].removed).toBe(true);
  });

  it('no reload on the first connect, one after a reconnect', async () => {
    let status: ((s: string) => void) | undefined;
    const { client } = fakeClient();
    const sub = client.channel;
    client.channel = (name: string) => { const api = sub(name); api.subscribe = (cb?: (s: string) => void) => { status = cb; cb?.('SUBSCRIBED'); return api; }; return api; };
    const l = vi.fn();
    const stop = listen({ table: 'tickets', filter: 'shop_id=eq.9' }, l, client as never);
    await tick();
    expect(l).not.toHaveBeenCalled();
    status!('CLOSED'); status!('SUBSCRIBED');
    expect(l).toHaveBeenCalledTimes(1);
    stop();
  });

  it('different filters get their own channel', async () => {
    const { client, channels } = fakeClient();
    const s1 = listen({ table: 'tickets', filter: 'shop_id=eq.1' }, vi.fn(), client as never);
    const s2 = listen({ table: 'tickets', filter: 'shop_id=eq.2' }, vi.fn(), client as never);
    await tick();
    expect(channels.map((c) => c.filter?.filter)).toEqual(['shop_id=eq.1', 'shop_id=eq.2']);
    s1(); s2();
  });

  it('signed out: no notifications channel; stopping before it opens leaves nothing behind', async () => {
    const { client, channels } = fakeClient(null);
    const stop = listen({ table: 'mine' }, vi.fn(), client as never);
    await tick();
    expect(channels).toHaveLength(0);
    stop();
    const signed = fakeClient();
    const early = listen({ table: 'mine' }, vi.fn(), signed.client as never);
    early();
    await tick();
    expect(signed.channels).toHaveLength(0);
  });
});
