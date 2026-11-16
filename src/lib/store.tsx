'use client';
/**
 * Local data store (demo mode). Keeps the whole app state in localStorage and syncs it
 * between open tabs with BroadcastChannel, so the customer app and the shop dashboard
 * see each other live in the same browser. One tab (the "leader") runs the clock.
 * Next step: replace this with Supabase (Postgres + Realtime) — see supabase/schema.sql.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import type { State } from './types';
import { advance, simNow } from './queue';
import { DEF_IDS, SCHEMA, SHOW_DEMO_SHOPS, createInitialState, demoShopExtras, stripDemoShops } from './seed';
import { startTrial } from './billing';
import { setSpeed } from './actions';

const KEY = 'ehlaqly:state';

/** Migrate old one-ticket states and refund any active legacy deposit once. */
function migrateCurrent(state: State): State {
  let refund = 0;
  for (const shop of state.shops) shop.depositAmount = 0;
  for (const ticket of Object.values(state.tickets)) {
    if (['queued', 'called', 'serving', 'done'].includes(ticket.status) && ticket.deposit > 0) {
      refund += ticket.deposit;
      ticket.deposit = 0;
      ticket.depositRefunded = true;
    }
  }
  state.me.wallet += refund;
  // schema 8: payments go straight to the shop. Demo shops get their numbers; the old wallet is gone.
  const now = Date.now();
  for (const shop of state.shops) {
    const old = shop as typeof shop & { plan?: unknown };
    if (DEF_IDS.includes(shop.id) && (!shop.payTo || !shop.sub)) Object.assign(shop, demoShopExtras(shop.id, shop.slug, shop.chairs.length, shop.priceMultiplier, now));
    // schema 9: shops registered in the demo start a 7-day trial
    if (!shop.sub && !DEF_IDS.includes(shop.id)) startTrial(shop, now);
    delete old.plan;
  }
  state.me.wallet = 0;
  state.myTicketIds = state.myTicketIds?.length ? state.myTicketIds : state.myTicketId ? [state.myTicketId] : [];
  state.schema = SCHEMA;
  state.version++;
  return state;
}

interface Ctx {
  s: State;
  now: number;
  dispatch: <R>(fn: (s: State, real: number) => R) => R;
  reset: () => void;
}
const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = useState<State | null>(null);
  const [real, setReal] = useState(0);
  const ref = useRef<State | null>(null);
  const bc = useRef<BroadcastChannel | null>(null);
  const leader = useRef(false);

  const commit = useCallback((next: State) => {
    if (next.schema !== SCHEMA) return;
    ref.current = next;
    setState(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    try { bc.current?.postMessage(next); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    let init: State | null = null;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) init = JSON.parse(raw) as State;
    } catch { /* ignore */ }
    if (init && init.schema >= 4 && init.schema < SCHEMA) {
      init = migrateCurrent(init);
      try { localStorage.setItem(KEY, JSON.stringify(init)); } catch { /* storage unavailable */ }
    } else if (!init || init.schema !== SCHEMA) {
      init = createInitialState(Date.now());
    }
    // Live site: only real shops. Sample shops (and anything linked to them) are removed.
    if (!SHOW_DEMO_SHOPS && stripDemoShops(init)) {
      try { localStorage.setItem(KEY, JSON.stringify(init)); } catch { /* storage unavailable */ }
    }
    // The demo speed control is gone: anyone left on a sped-up clock goes back to real time.
    if (init.clock.speed !== 1) setSpeed(init, Date.now(), 1);
    ref.current = init;
    setState(init);
    setReal(Date.now());

    if ('BroadcastChannel' in window) {
      bc.current = new BroadcastChannel('ehlaqly');
      bc.current.onmessage = (e: MessageEvent<State>) => {
        // ignore tabs still running an older version of the app
        if (ref.current && e.data && e.data.schema === SCHEMA && e.data.version > ref.current.version) {
          ref.current = e.data;
          setState(e.data);
        }
      };
    }

    let release: (() => void) | undefined;
    if (navigator.locks?.request) {
      navigator.locks
        .request('ehlaqly-clock', () => new Promise<void>((res) => { leader.current = true; release = res; }))
        .catch(() => { leader.current = true; });
    } else {
      leader.current = true;
    }

    const iv = window.setInterval(() => {
      const r = Date.now();
      setReal(r);
      if (leader.current && ref.current) {
        const next = structuredClone(ref.current);
        if (advance(next, r)) {
          next.version = ref.current.version + 1;
          commit(next);
        }
      }
    }, 1000);

    return () => {
      window.clearInterval(iv);
      bc.current?.close();
      bc.current = null;
      leader.current = false;
      release?.();
    };
  }, [commit]);

  const dispatch = useCallback(<R,>(fn: (s: State, real: number) => R): R => {
    const cur = ref.current!;
    const next = structuredClone(cur);
    const r = Date.now();
    advance(next, r);
    const out = fn(next, r);
    next.version = cur.version + 1;
    commit(next);
    setReal(r);
    return out;
  }, [commit]);

  const reset = useCallback(() => {
    const next = createInitialState(Date.now());
    next.version = (ref.current?.version ?? 0) + 1;
    commit(next);
  }, [commit]);

  // Public pages for Google (area pages) render on the server without the app state.
  if (!state && (pathname?.startsWith('/area/') || pathname === '/app')) return <>{children}</>;
  if (!state) {
    return (
      <div className="boot" aria-busy="true">
        <span className="pole" aria-hidden="true" />
        <span>احلقلي</span>
      </div>
    );
  }
  return (
    <StoreCtx.Provider value={{ s: state, now: simNow(state, real || Date.now()), dispatch, reset }}>
      {children}
      {extra}
    </StoreCtx.Provider>
  );
}

export function useApp() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error('useApp must be used inside StoreProvider');
  return c;
}
