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
 */
export type Watch = { table: 'tickets' | 'booking_chat_events'; filter: string } | { table: 'mine' };

export function useLive(load: () => unknown, watch: Watch[], fallbackMs = 60000, enabled = true) {
  const fn = useRef(load);
  fn.current = load;
  const key = JSON.stringify(watch);

  useEffect(() => {
    if (!enabled || !sbAvailable) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // several rows often change together (a group booking): one reload for the burst
    const kick = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { void fn.current(); }, 350); };
    let alive = true;
    const client = sb();
    const name = `live:${key}:${Math.random().toString(36).slice(2, 8)}`;
    const channel = client.channel(name);
    void (async () => {
      const list = JSON.parse(key) as Watch[];
      let uid: string | null = null;
      if (list.some((w) => w.table === 'mine')) uid = (await client.auth.getSession()).data.session?.user.id ?? null;
      if (!alive) return;
      for (const w of list) {
        if (w.table !== 'mine') channel.on('postgres_changes', { event: '*', schema: 'public', table: w.table, filter: w.filter }, kick);
        else if (uid) channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, kick);
      }
      // after a reconnect, catch up on anything missed while offline
      channel.subscribe((status) => { if (status === 'SUBSCRIBED') kick(); });
    })();
    return () => { alive = false; if (timer) clearTimeout(timer); void client.removeChannel(channel); };
  }, [key, enabled]);

  usePoll(load, fallbackMs, enabled, fallbackMs * 2);
}
