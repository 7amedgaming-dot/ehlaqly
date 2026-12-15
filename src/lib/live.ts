'use client';
import { useEffect, useRef } from 'react';
import { sb, sbAvailable } from './sb';
import { usePoll } from './poll';

/**
 * Live updates without hammering the database: the screen reloads the moment a row it cares about
 * changes (Supabase Realtime, filtered and protected by RLS — people only receive rows they may read),
 * plus a slow poll as a safety net in case the socket drops.
 *
 *  watch: 'tickets' rows by filter (e.g. shop_id=eq.<id>, group_id=eq.<id>), and/or 'mine' = new
 *         notifications for the signed-in person (covers home-visit offers, chat messages, requests).
 *
 * One Realtime channel per watched thing, shared by every screen part that watches it: the desk's
 * queue and its chat badges both watch 'mine' over a single subscription.
 */
type Watch = { table: 'tickets' | 'booking_chat_events'; filter: string } | { table: 'mine' };

type Listener = () => void;
type Shared = { listeners: Set<Listener>; stop: () => void };

/** The client a shared channel is made on. Tests replace it. */
type Client = {
  channel(name: string): Channel;
  removeChannel(c: Channel): unknown;
  auth: { getSession(): Promise<{ data: { session: { user: { id: string } } | null } }> };
};
type Channel = {
  on(type: 'postgres_changes', filter: Record<string, string>, cb: () => void): Channel;
  subscribe(cb?: (status: string) => void): unknown;
};

const shared = new Map<string, Shared>();
let seq = 0;

function open(spec: string, client: Client): Shared {
  const listeners = new Set<Listener>();
  const fire = () => { for (const l of [...listeners]) l(); };
  let alive = true;
  let channel: Channel | null = null;
  const w = JSON.parse(spec) as Watch;
  void (async () => {
    let filter: Record<string, string>;
    if (w.table === 'mine') {
      const uid = (await client.auth.getSession()).data.session?.user.id ?? null;
      if (!uid) return;
      filter = { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` };
    } else {
      filter = { event: '*', schema: 'public', table: w.table, filter: w.filter };
    }
    if (!alive) return;
    channel = client.channel(`live:${spec}:${++seq}`).on('postgres_changes', filter, fire);
    // after a reconnect, catch up on anything missed while offline. Not on the first connect: every screen has
    // just loaded, so that would reload it twice on open. shortcut: a change in the ~0.5 s before the first
    // connect waits for the slow poll; fire on the first connect too if that ever matters.
    let connected = false;
    channel.subscribe((status) => { if (status === 'SUBSCRIBED') { if (connected) fire(); connected = true; } });
  })();
  return { listeners, stop: () => { alive = false; if (channel) void client.removeChannel(channel); } };
}

/** Listen to one watched thing; the channel opens with the first listener and closes with the last. */
export function listen(w: Watch, listener: Listener, client: Client = sb() as unknown as Client): () => void {
  const spec = JSON.stringify(w.table === 'mine' ? { table: 'mine' } : { table: w.table, filter: w.filter });
  let entry = shared.get(spec);
  if (!entry) { entry = open(spec, client); shared.set(spec, entry); }
  entry.listeners.add(listener);
  return () => {
    const e = shared.get(spec);
    if (!e) return;
    e.listeners.delete(listener);
    if (e.listeners.size === 0) { shared.delete(spec); e.stop(); }
  };
}

export function useLive(load: () => unknown, watch: Watch[], fallbackMs = 60000, enabled = true) {
  const fn = useRef(load);
  fn.current = load;
  const key = JSON.stringify(watch);

  useEffect(() => {
    if (!enabled || !sbAvailable) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // several rows often change together (a group booking): one reload for the burst
    const kick = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { void fn.current(); }, 350); };
    const stops = (JSON.parse(key) as Watch[]).map((w) => listen(w, kick));
    return () => { if (timer) clearTimeout(timer); for (const s of stops) s(); };
  }, [key, enabled]);

  usePoll(load, fallbackMs, enabled, fallbackMs * 2);
}
