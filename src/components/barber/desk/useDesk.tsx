import { useCallback, useEffect, useRef, useState } from 'react';
import { call, type RpcName } from '@/lib/sb';
import { useLive } from '@/lib/live';
import { usePrefs } from '@/lib/prefs-context';
import { playTone } from '@/lib/sound';
import { type MyShop, type Req, type Accepted, type State } from './types';

/** Rings, vibrates and shows a system notification when new requests arrive (while the screen is open). */
function useNewRequestAlert(ids: string[]) {
  const seen = useRef<Set<string> | null>(null);
  const { prefs } = usePrefs();
  const opts = useRef(prefs);
  opts.current = prefs;
  useEffect(() => {
    const fresh = seen.current ? ids.filter((x) => !seen.current!.has(x)) : [];
    seen.current = new Set(ids);
    document.title = ids.length ? `(${ids.length}) طلبات · احلقلي` : 'احلقلي';
    if (!fresh.length) return;
    // «الإعدادات» → sound on / off, its tone, and vibration (master plan R8.8)
    if (opts.current.sound) playTone(opts.current.tone);
    if (opts.current.vibrate) navigator.vibrate?.([200, 100, 200]);
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification('طلب حجز جديد', { body: 'افتح احلقلي واقبل أو ارفض.', icon: '/icon.svg', tag: 'ehlaqly-request' }); } catch { /* ignore */ }
    }
  }, [ids]);
}

export function useDesk(shop: MyShop, withState: boolean) {
  const [reqs, setReqs] = useState<Req[]>([]);
  const [accepted, setAccepted] = useState<Accepted[]>([]);
  const [st, setSt] = useState<State | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [acted, setActed] = useState(0);
  const load = useCallback(async () => {
    try {
      const [r, a, s] = await Promise.all([
        call<Req[]>('shop_requests', { p_shop: shop.id }),
        call<Accepted[]>('shop_accepted', { p_shop: shop.id }),
        withState ? call<State>('shop_state', { p_shop: shop.id }) : Promise.resolve(null),
      ]);
      setReqs(r); setAccepted(a); setSt(s);
    } catch (e) { setMsg((e as Error).message); }
  }, [shop.id, withState]);
  // instant on any change to this shop's bookings or a new notification for me; slow poll as a safety net
  useLive(load, [{ table: 'tickets', filter: `shop_id=eq.${shop.id}` }, { table: 'mine' }], 30000);
  useNewRequestAlert(reqs.map((r) => r.request_id));
  const act = async (fn: RpcName, args: Record<string, unknown>, ok?: string) => {
    try {
      const r = await call<{ numbers?: number[] } | null>(fn, args);
      setMsg(ok ? ok + (r?.numbers ? ` · الأرقام: ${r.numbers.map((n) => `#${n}`).join(' و')}` : '') : null);
      await load(); setActed((n) => n + 1); return true;
    } catch (e) { setMsg((e as Error).message); return false; }
  };
  return { reqs, accepted, st, msg, setMsg, act, load, acted };
}

export type Act = ReturnType<typeof useDesk>['act'];
