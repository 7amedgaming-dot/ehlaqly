/**
 * Core queue engine for Ehlaqly. Pure functions that mutate a State object in place.
 * Time is "simulated time" in ms (equals real time at speed 1; faster in demo mode).
 * Everything here is deterministic given the state (randomness comes from state.seed),
 * so it is unit-testable and safe to run in several browser tabs.
 */
import type { AppEvent, Shop, State, Ticket, TicketSource, TravelMode, ServiceKey, PayMethod } from './types';
import { MAIN_KEYS, NAMES, bundle, ticketLabel } from './catalog';
import { takeTickets } from './billing';

export const MIN = 60_000;

export function rnd(s: { seed: number }): number {
  s.seed = (s.seed + 0x6d2b79f5) | 0;
  let t = s.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const pick = <T,>(s: { seed: number }, a: readonly T[]): T => a[Math.floor(rnd(s) * a.length)];

export const simNow = (s: State, real: number) => s.clock.baseSim + (real - s.clock.baseReal) * s.clock.speed;

export function distKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)) * 10) / 10;
}

export function travelMin(s: State, shop: Shop, mode: TravelMode) {
  const d = distKm(s.me.location, shop);
  return mode === 'walk' ? Math.round(d * 12) + 1 : Math.round(d * 3) + 4;
}

export const shopById = (s: State, id: string) => s.shops.find((x) => x.id === id);
export const shopBySlug = (s: State, slug: string) => s.shops.find((x) => x.slug === slug);
export const myTickets = (s: State): Ticket[] => {
  const ids = s.myTicketIds !== undefined ? s.myTicketIds : s.myTicketId ? [s.myTicketId] : [];
  return ids.map((id) => s.tickets[id]).filter((t): t is Ticket => !!t);
};
export const myTicket = (s: State): Ticket | null => {
  const selected = s.myTicketId ? s.tickets[s.myTicketId] : null;
  if (selected) return selected;
  const all = myTickets(s);
  return all.find((t) => ['queued', 'called', 'serving', 'done'].includes(t.status)) ?? all[0] ?? null;
};

export function pushEvent(s: State, e: Omit<AppEvent, 'id'>) {
  s.seq++;
  s.events.push({ ...e, id: `e${s.seq}` });
  if (s.events.length > 40) s.events.splice(0, s.events.length - 40);
}

export function newTicket(
  s: State,
  shop: Shop,
  service: ServiceKey,
  source: TicketSource,
  o: {
    at: number; pref?: number | null; name?: string; phone?: string; isMine?: boolean; checkedIn?: boolean; mode?: TravelMode;
    services?: ServiceKey[]; people?: number;
  },
): Ticket {
  s.seq++;
  const b = bundle(shop, o.services?.length ? o.services : [service], o.people ?? 1);
  const t: Ticket = {
    id: `t${s.seq}`,
    shopId: shop.id,
    no: shop.nextNo++,
    name: o.name || pick(s, NAMES),
    phone: o.phone,
    service: b.keys[0],
    ...(b.keys.length > 1 || b.people > 1 ? { services: b.keys, people: b.people } : {}),
    durationMin: b.durationMin,
    price: b.price,
    source,
    preferredChair: o.pref ?? null,
    checkedIn: o.checkedIn ?? true,
    graceUsed: false,
    bumps: 0,
    isMine: o.isMine ?? false,
    travelMode: o.mode ?? 'walk',
    status: 'queued',
    createdAt: o.at,
    initialWaitMin: 0,
    notifiedLeaveAt: null,
    calledAt: null,
    startedAt: null,
    finishedAt: null,
    chairIndex: null,
    barber: null,
    deposit: 0,
  };
  s.tickets[t.id] = t;
  return t;
}

function argmin(a: number[]) {
  let k = 0;
  for (let i = 1; i < a.length; i++) if (a[i] < a[k]) k = i;
  return k;
}

export interface Estimate {
  avail: number[];
  starts: Record<string, number>;
  assign: Record<string, number>;
}

/** Minutes until each chair is free, and the expected start (minutes from now) of every queued ticket. */
export function estimate(s: State, shop: Shop, now: number): Estimate {
  const avail = shop.chairs.map((c) => {
    if (!shop.isOpen || c.status === 'off') return Infinity;
    if (c.status === 'busy') return Math.max(0, ((c.endsAt ?? now) - now) / MIN);
    if (c.status === 'waiting') {
      const t = c.ticketId ? s.tickets[c.ticketId] : undefined;
      return Math.max(0, ((c.graceUntil ?? now) - now) / MIN) + (t?.durationMin ?? 0);
    }
    return 0;
  });
  const starts: Record<string, number> = {};
  const assign: Record<string, number> = {};
  if (!avail.length) return { avail, starts, assign };
  for (const id of shop.queue) {
    const t = s.tickets[id];
    if (!t) continue;
    const p = t.preferredChair;
    const i = p != null && shop.chairs[p] && shop.chairs[p].status !== 'off' ? p : argmin(avail);
    starts[id] = avail[i];
    assign[id] = i;
    avail[i] += t.durationMin;
  }
  return { avail, starts, assign };
}

export function waitForNew(s: State, shop: Shop, pref: number | null, now: number) {
  const { avail } = estimate(s, shop, now);
  if (pref != null) return avail[pref] ?? Infinity;
  return avail.length ? Math.min(...avail) : Infinity;
}

export function startService(s: State, shop: Shop, ci: number, t: Ticket, at: number) {
  const c = shop.chairs[ci];
  const dur = Math.max(5, Math.round(t.durationMin * (0.85 + rnd(s) * 0.3)));
  c.status = 'busy';
  c.ticketId = t.id;
  c.endsAt = at + dur * MIN;
  c.graceUntil = null;
  t.status = 'serving';
  t.startedAt = at;
  t.chairIndex = ci;
  t.barber = c.barber;
  if (t.isMine) pushEvent(s, { to: 'customer', shopId: shop.id, title: 'بدأت الحلاقة', body: `مع ${c.barber} · ${ticketLabel(t)}`, kind: 'info', at });
}

const randomMethod = (s: State): PayMethod =>
  rnd(s) < 0.55 ? 'cash' : pick<PayMethod>(s, ['vodafone_cash', 'card', 'instapay']);

export function finishChair(s: State, shop: Shop, ci: number, at: number) {
  const c = shop.chairs[ci];
  const t = c.ticketId ? s.tickets[c.ticketId] : undefined;
  c.status = 'free';
  c.ticketId = null;
  c.endsAt = null;
  c.graceUntil = null;
  if (!t) return;
  t.status = 'done';
  t.finishedAt = at;
  s.seq++;
  s.sales.push({
    id: `sale${s.seq}`,
    shopId: shop.id,
    ticketId: t.id,
    at,
    name: t.name,
    service: t.service,
    ...(t.services || t.people ? { label: ticketLabel(t) } : {}),
    barber: c.barber,
    price: t.price,
    tip: 0,
    method: t.isMine ? null : randomMethod(s),
    source: t.source,
  });
  if (s.sales.length > 600) s.sales.splice(0, s.sales.length - 600);
  if (t.isMine) {
    pushEvent(s, { to: 'customer', shopId: shop.id, title: 'نعيمًا!', body: 'خلصت الحلاقة. ادفع وقيّم الحلاق من الأبليكيشن.', kind: 'ok', at });
  } else {
    t.status = 'paid';
  }
}

/** Seat the next eligible ticket on a free chair. App customers who haven't arrived get a grace period instead. */
export function pullNext(s: State, shop: Shop, ci: number, at: number): boolean {
  const c = shop.chairs[ci];
  if (!c || c.status !== 'free') return false;
  const k = shop.queue.findIndex((id) => {
    const t = s.tickets[id];
    if (!t || t.status !== 'queued') return false;
    const p = t.preferredChair;
    return p == null || p === ci || shop.chairs[p]?.status === 'off';
  });
  if (k < 0) return false;
  const [id] = shop.queue.splice(k, 1);
  const t = s.tickets[id];
  if (!t.checkedIn) {
    const tr = travelMin(s, shop, t.travelMode);
    const since = t.notifiedLeaveAt != null ? (at - t.notifiedLeaveAt) / MIN : 0;
    const grace = Math.max(shop.graceMin, tr + 5 - since);
    c.status = 'waiting';
    c.ticketId = id;
    c.graceUntil = at + grace * MIN;
    c.endsAt = null;
    t.status = 'called';
    t.calledAt = at;
    t.chairIndex = ci;
    t.barber = c.barber;
    if (t.isMine)
      pushEvent(s, { to: 'customer', shopId: shop.id, title: 'دورك جه!', body: `الكرسي مستنيك عند ${c.barber}. عندك ${Math.ceil(grace)} دقيقة توصل.`, kind: 'bell', at });
    pushEvent(s, { to: 'shop', shopId: shop.id, title: 'زبون الأبليكيشن عليه الدور', body: `#${t.no} ${t.name}: كرسي ${c.barber} محجوزله لحد ما يوصل.`, kind: 'warn', at });
  } else {
    startService(s, shop, ci, t, at);
  }
  return true;
}

/** Grace period ran out: first time → back of the queue; second time → no-show (booking cancelled). */
export function expireGrace(s: State, shop: Shop, ci: number, at: number) {
  const c = shop.chairs[ci];
  const t = c.ticketId ? s.tickets[c.ticketId] : undefined;
  c.status = 'free';
  c.ticketId = null;
  c.graceUntil = null;
  if (!t) return;
  t.chairIndex = null;
  t.barber = null;
  t.calledAt = null;
  if (!t.graceUsed) {
    t.graceUsed = true;
    t.status = 'queued';
    shop.queue.push(t.id);
    if (t.isMine)
      pushEvent(s, { to: 'customer', shopId: shop.id, title: 'فاتك الدور', body: 'عدّت المهلة ومجتش، فرجعناك آخر الدور. أول ما توصل دوس «وصلت المحل».', kind: 'warn', at });
    pushEvent(s, { to: 'shop', shopId: shop.id, title: 'الزبون مجاش في المهلة', body: `#${t.no} اترجع آخر الدور، والكرسي راح للي بعده.`, kind: 'warn', at });
  } else {
    t.status = 'no_show';
    if (t.isMine) {
      s.me.missed++;
      pushEvent(s, { to: 'customer', shopId: shop.id, title: 'اتلغى دورك', body: 'مجتش مرتين في المهلة، فاتلغى الحجز.', kind: 'warn', at });
    }
    pushEvent(s, { to: 'shop', shopId: shop.id, title: 'زبون مجاش', body: `#${t.no} ${t.name} اتسجل غياب.`, kind: 'warn', at });
  }
}

function newArrival(s: State, shop: Shop, at: number) {
  const active = shop.chairs.filter((c) => c.status !== 'off').length;
  if (shop.isOpen && active > 0 && shop.queue.length < active + 1 && !takeTickets(s, shop, 1, at, () => {})) {
    const t = newTicket(s, shop, pick(s, MAIN_KEYS), rnd(s) < 0.5 ? 'app' : 'walk_in', { at });
    shop.queue.push(t.id);
    pushEvent(s, {
      to: 'shop',
      shopId: shop.id,
      title: t.source === 'app' ? 'حجز جديد من الأبليكيشن' : 'زبون جديد اتضاف للدور',
      body: `#${t.no} ${t.name} · ${ticketLabel(t)}`,
      kind: 'info',
      at,
    });
  }
  shop.nextArrivalAt = at + (6 + rnd(s) * 20) * MIN;
}

export function fill(s: State, shop: Shop, at: number) {
  if (!shop.autoAdvance || !shop.isOpen) return;
  shop.chairs.forEach((_, i) => pullNext(s, shop, i, at));
}

/** Send the "leave now" notification once, when the expected start ≤ travel time + 5 minutes. */
export function checkLeave(s: State, now: number): boolean {
  let changed = false;
  for (const t of myTickets(s)) {
    if (t.status !== 'queued' || t.checkedIn || t.notifiedLeaveAt != null) continue;
    const shop = shopById(s, t.shopId);
    if (!shop) continue;
    const st = estimate(s, shop, now).starts[t.id];
    if (st == null) continue;
    const tr = travelMin(s, shop, t.travelMode);
    if (st > tr + 5) continue;
    t.notifiedLeaveAt = now;
    const member = t.groupSize ? `الفرد ${t.groupIndex}` : 'دورك';
    pushEvent(s, {
      to: 'customer',
      shopId: shop.id,
      title: t.groupSize ? `اتحرك للفرد ${t.groupIndex}` : 'اتحرك دلوقتي',
      body: `${member === 'دورك' ? 'دورك' : `دور ${member}`} في ${shop.name} بعد حوالي ${Math.max(0, Math.ceil(st))} دقيقة، والمشوار ${tr} دقيقة ${t.travelMode === 'walk' ? 'مشي' : 'بالعربية'}.`,
      kind: 'bell',
      at: now,
    });
    changed = true;
  }
  return changed;
}

/** Move the world forward to `real` time, processing timed events in order. Returns true if anything changed. */
export function advance(s: State, real: number): boolean {
  const now = simNow(s, real);
  let changed = false;
  if (now - s.lastSim > 6 * 60 * MIN) {
    // Long gap (tab was closed): skip the backlog instead of replaying hours of events.
    for (const shop of s.shops) if (shop.nextArrivalAt < now - 60 * MIN) shop.nextArrivalAt = now - 60 * MIN;
  }
  for (let guard = 0; guard < 600; guard++) {
    type Next = { at: number; kind: 'finish' | 'grace' | 'arrival'; shop: Shop; ci: number };
    let b: Next | null = null;
    for (const shop of s.shops) {
      for (let ci = 0; ci < shop.chairs.length; ci++) {
        const c = shop.chairs[ci];
        if (c.status === 'busy' && c.endsAt != null && (!b || c.endsAt < b.at)) b = { at: c.endsAt, kind: 'finish', shop, ci };
        if (c.status === 'waiting' && c.graceUntil != null && (!b || c.graceUntil < b.at)) b = { at: c.graceUntil, kind: 'grace', shop, ci };
      }
      if (!b || shop.nextArrivalAt < b.at) b = { at: shop.nextArrivalAt, kind: 'arrival', shop, ci: -1 };
    }
    if (!b || b.at > now) break;
    if (b.kind === 'finish') finishChair(s, b.shop, b.ci, b.at);
    else if (b.kind === 'grace') expireGrace(s, b.shop, b.ci, b.at);
    else newArrival(s, b.shop, b.at);
    fill(s, b.shop, b.at);
    changed = true;
  }
  for (const shop of s.shops) {
    const before = shop.queue.length;
    fill(s, shop, now);
    if (shop.queue.length !== before) changed = true;
  }
  if (checkLeave(s, now)) changed = true;
  s.lastSim = now;
  return changed;
}
