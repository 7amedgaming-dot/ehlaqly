/** User actions (customer, shop, admin). Each mutates the state and returns an error message or null. */
import type { DemoAccount, PayMethod, PlanCycle, PlanKey, ServiceKey, Shop, State, TravelMode } from './types';
import { PAY_KEYS, PAY_METHODS, SERVICES, offered, priceOf, shopPayKeys, ticketLabel } from './catalog';
import { SHOP_FULL_FOR_CUSTOMER, cancelTrial, checkout, setAutoRenew, settleInvoice, startTrial, takeTickets } from './billing';
import {
  checkLeave, estimate, fill, finishChair, myTicket, myTickets, newTicket, pullNext, pushEvent, shopById, simNow, startService,
} from './queue';

const ACTIVE = ['queued', 'called', 'serving', 'done'];
export const hasActiveTicket = (s: State) => {
  return myTickets(s).some((t) => ACTIVE.includes(t.status));
};

function selectNextTicket(s: State, currentId?: string) {
  const ids = s.myTicketIds !== undefined ? s.myTicketIds : currentId ? [currentId] : [];
  const next = ids.find((id) => {
    const t = s.tickets[id];
    return t && ACTIVE.includes(t.status);
  });
  // Only keep showing a ticket that still needs attention; otherwise the "دوري" tab goes back to empty.
  s.myTicketId = next ?? null;
}

/* ---------------- customer ---------------- */

/** Customer sign-up / sign-in: name and phone only. */
/* ---------------- accounts (demo; production uses Supabase Auth and the profiles table) ---------------- */

const findAccount = (s: State, phone: string, role: DemoAccount['role']) => (s.accounts ?? []).find((a) => a.phone === phone && a.role === role);

/** Put an account on this device: restores its own data, nothing from the previous person. */
function enter(s: State, acct: DemoAccount) {
  const d = acct.data;
  Object.assign(s.me, {
    loggedIn: true, role: acct.role, name: acct.name, phone: acct.phone,
    shopId: acct.shopId, staffRole: acct.staffRole, chairIndex: acct.chairIndex,
    phoneVerified: d?.phoneVerified ?? true,
    favorites: d?.favorites ?? [], lastBooking: d?.lastBooking ?? null, reminderAt: d?.reminderAt ?? null,
    history: d?.history ?? [], visits: d?.visits ?? 0, points: d?.points ?? 0, missed: d?.missed ?? 0,
  });
  s.myTicketIds = d?.myTicketIds ?? [];
  s.myTicketId = null;
}

function saveAccount(s: State, acct: DemoAccount) {
  s.accounts = [...(s.accounts ?? []).filter((a) => !(a.phone === acct.phone && a.role === acct.role)), acct];
}

/** Customer sign-up: name and phone (after the OTP step). */
export function login(s: State, a: { name: string; phone: string }) {
  const phone = a.phone.trim();
  const existing = findAccount(s, phone, 'customer');
  const acct: DemoAccount = existing ?? { phone, role: 'customer', name: a.name.trim(), shopId: null, staffRole: null, chairIndex: null };
  if (a.name.trim()) acct.name = a.name.trim();
  saveAccount(s, acct);
  enter(s, acct);
  return null;
}

/** Sign in with a phone that already has an account in this system (customer or barber). */
export function signIn(s: State, a: { phone: string; system: 'customer' | 'barber' }) {
  const acct = findAccount(s, a.phone.trim(), a.system);
  if (!acct) return a.system === 'customer' ? 'مفيش حساب بالرقم ده. اعمل حساب جديد.' : 'مفيش محل أو حلاق مسجل بالرقم ده. سجّل محلك أو ادخل بكود المحل.';
  if (acct.role === 'barber' && (!acct.shopId || !shopById(s, acct.shopId))) return 'الحساب ده مش مربوط بمحل. ادخل بكود المحل من صاحبه.';
  enter(s, acct);
  return null;
}

/** Sign out: save this account's data with it, then clear everything personal from the device. */
export function logout(s: State) {
  if (s.me.loggedIn && s.me.role) {
    const acct = findAccount(s, s.me.phone, s.me.role);
    if (acct) {
      acct.data = {
        favorites: s.me.favorites, lastBooking: s.me.lastBooking, reminderAt: s.me.reminderAt, history: s.me.history,
        visits: s.me.visits, points: s.me.points, missed: s.me.missed, phoneVerified: s.me.phoneVerified, myTicketIds: s.myTicketIds,
      };
    }
  }
  Object.assign(s.me, {
    loggedIn: false, role: null, name: '', phone: '', phoneVerified: false, shopId: null, staffRole: null, chairIndex: null,
    favorites: [], lastBooking: null, reminderAt: null, history: [], visits: 0, points: 0, missed: 0,
  });
  s.myTicketIds = [];
  s.myTicketId = null;
  return null;
}

/** Demo only: open the admin panel. In production the admin role is set in the database by the platform owner and never chosen by a user. */
export function demoAdminLogin(s: State) {
  logout(s);
  Object.assign(s.me, { loggedIn: true, role: 'admin', name: 'إدارة احلقلي (تجريبي)', phone: '' });
  return null;
}

/** One-tap WhatsApp confirmation of the phone number (simulated in the demo). */
export function confirmPhone(s: State) {
  s.me.phoneVerified = true;
  return null;
}

export interface NewShopInput {
  shopName: string;
  area: string;
  lat: number;
  lng: number;
  hours: string;
  barbers: string[];
  ownerChair: number | null;
  prices: Partial<Record<ServiceKey, number>>;
}

/** Shop owner sign-up: creates an unverified shop (hidden from customers until the admin verifies it). */
export function registerOwner(s: State, real: number, a: { name: string; phone: string; shop: NewShopInput }) {
  const names = a.shop.barbers.map((b) => b.trim()).filter(Boolean);
  if (!a.shop.shopName.trim()) return 'اكتب اسم المحل.';
  if (!names.length) return 'لازم يبقى فيه كرسي واحد على الأقل.';
  s.seq++;
  const id = `u${s.seq}`;
  const code = `${String.fromCharCode(65 + (s.seq % 26))}${String.fromCharCode(65 + ((s.seq * 7) % 26))}${1000 + ((s.seq * 7919) % 9000)}`;
  const shop: Shop = {
    id,
    slug: `shop-${s.seq}`,
    name: a.shop.shopName.trim(),
    area: a.shop.area.trim() || 'العنوان لسه متكتبش',
    lat: a.shop.lat,
    lng: a.shop.lng,
    rating: 0,
    reviewsCount: 0,
    priceMultiplier: 1,
    prices: a.shop.prices,
    hours: a.shop.hours,
    verified: false,
    inviteCode: code,
    isOpen: true,
    autoAdvance: true,
    depositAmount: 0,
    graceMin: 5,
    nextNo: 1,
    nextArrivalAt: Number.MAX_SAFE_INTEGER,
    chairs: names.map((b) => ({ barber: b, commissionPct: 40, status: 'free', ticketId: null, endsAt: null, graceUntil: null })),
    queue: [],
    reviews: [],
  };
  startTrial(shop, simNow(s, real));
  s.shops.push(shop);
  const owner: DemoAccount = { phone: a.phone.trim(), role: 'barber', name: a.name.trim(), shopId: id, staffRole: 'owner', chairIndex: a.shop.ownerChair };
  saveAccount(s, owner);
  enter(s, owner);
  pushEvent(s, { to: 'shop', shopId: id, title: 'محلك اتسجل', body: 'هيظهر للزباين بعد ما فريق احلقلي يراجعه. معاك 7 أيام تجربة ببلاش.', kind: 'ok', at: simNow(s, real) });
  return null;
}

/** Barber who works in a shop joins it with the owner's invite code. */
export function joinAsWorker(s: State, real: number, a: { name: string; phone: string; code: string }) {
  const shop = s.shops.find((x) => x.inviteCode.toUpperCase() === a.code.trim().toUpperCase());
  if (!shop) return 'الكود ده مش مظبوط. اطلبه تاني من صاحب المحل.';
  const name = a.name.trim();
  let ci = shop.chairs.findIndex((c) => c.barber === name);
  if (ci < 0) {
    shop.chairs.push({ barber: name, commissionPct: 40, status: 'off', ticketId: null, endsAt: null, graceUntil: null });
    ci = shop.chairs.length - 1;
  }
  const worker: DemoAccount = { phone: a.phone.trim(), role: 'barber', name, shopId: shop.id, staffRole: 'worker', chairIndex: ci };
  saveAccount(s, worker);
  enter(s, worker);
  pushEvent(s, { to: 'shop', shopId: shop.id, title: 'صنايعي جديد انضم', body: `${name} انضم للمحل.`, kind: 'ok', at: simNow(s, real) });
  return null;
}

export function book(
  s: State, real: number,
  a: { shopId: string; service: ServiceKey; services?: ServiceKey[]; people?: number; members?: ServiceKey[][]; pref: number | null; mode: TravelMode; requestId?: string },
) {
  // A retried request (double tap, network retry) must not create or count tickets twice.
  if (a.requestId && s.requests?.includes(a.requestId)) return null;
  if (!s.me.loggedIn) return 'لازم تسجل دخول الأول.';
  if (hasActiveTicket(s)) return 'عندك حجز شغال بالفعل.';
  const shop = shopById(s, a.shopId);
  if (!shop) return 'المحل مش موجود.';
  if (!shop.isOpen) return 'المحل مقفول دلوقتي.';
  if (a.members?.some((services) => !services.length)) return 'اختار خدمة لكل فرد.';
  if (!a.members && a.services && !a.services.length) return 'اختار خدمة واحدة على الأقل.';
  const now = simNow(s, real);
  const orders = a.members?.length ? a.members : Array.from({ length: Math.max(1, a.people ?? 1) }, () => a.services?.length ? a.services : [a.service]);
  // The whole group fits in the shop's monthly limit, or none of it is created.
  if (takeTickets(s, shop, orders.length, now, (title, body, kind) => pushEvent(s, { to: 'shop', shopId: shop.id, title, body, kind, at: now }))) return SHOP_FULL_FOR_CUSTOMER;
  if (a.requestId) s.requests = [...(s.requests ?? []).slice(-99), a.requestId];
  const groupId = `g${s.seq + 1}`;
  const tickets = orders.map((services, i) => {
    const t = newTicket(s, shop, services[0] ?? a.service, 'app', {
      at: now, pref: a.pref, isMine: true, checkedIn: false, mode: a.mode,
      name: orders.length > 1 ? `${s.me.name} · فرد ${i + 1}` : s.me.name, phone: s.me.phone,
      services, people: 1,
    });
    if (orders.length > 1) { t.groupId = groupId; t.groupIndex = i + 1; t.groupSize = orders.length; }
    shop.queue.push(t.id);
    t.initialWaitMin = Math.max(1, estimate(s, shop, now).starts[t.id] ?? 1);
    pushEvent(s, { to: 'shop', shopId: shop.id, title: 'حجز جديد من الأبليكيشن', body: `#${t.no} ${t.name} · ${ticketLabel(t)}`, kind: 'info', at: now });
    return t;
  });
  // Free, separate queue number for every member of the group.
  s.myTicketIds = tickets.map((t) => t.id);
  s.myTicketId = tickets[0]?.id ?? null;
  s.me.lastBooking = { shopId: shop.id, members: orders.map((m) => [...m]), pref: a.pref, mode: a.mode };
  s.me.reminderAt = null;
  pushEvent(s, { to: 'customer', shopId: shop.id, title: orders.length > 1 ? 'اتحجزت أدوار المجموعة' : 'اتحجز دورك', body: orders.length > 1 ? `حجزنا ${orders.length} أدوار في ${shop.name}. لكل فرد رقم وخدماته.` : `رقمك #${tickets[0]?.no} في ${shop.name}. هنقولك تتحرك امتى.`, kind: 'ok', at: now });
  if (!s.me.phoneVerified)
    pushEvent(s, { to: 'customer', shopId: shop.id, title: 'أكّد رقمك على واتساب', body: `بعتنالك رسالة على ${s.me.phone}. دوس «تأكيد» فيها مرة واحدة بس.`, kind: 'info', at: now });
  fill(s, shop, now);
  checkLeave(s, now);
  return null;
}

export function joinQr(s: State, real: number, a: { shopId: string; name: string; phone: string; service: ServiceKey }) {
  if (hasActiveTicket(s)) return 'عندك حجز شغال بالفعل.';
  const shop = shopById(s, a.shopId);
  if (!shop) return 'المحل مش موجود.';
  if (!shop.isOpen) return 'المحل مقفول دلوقتي.';
  const now = simNow(s, real);
  if (takeTickets(s, shop, 1, now, (title, body, kind) => pushEvent(s, { to: 'shop', shopId: shop.id, title, body, kind, at: now }))) return SHOP_FULL_FOR_CUSTOMER;
  const t = newTicket(s, shop, a.service, 'qr', { at: now, isMine: true, checkedIn: true, name: a.name.trim(), phone: a.phone.trim() });
  shop.queue.push(t.id);
  s.myTicketId = t.id;
  s.myTicketIds = [t.id];
  t.initialWaitMin = Math.max(1, estimate(s, shop, now).starts[t.id] ?? 1);
  pushEvent(s, { to: 'customer', shopId: shop.id, title: 'دخلت الدور', body: `رقمك #${t.no}. استنى في المحل والحلاق هيناديك.`, kind: 'ok', at: now });
  pushEvent(s, { to: 'shop', shopId: shop.id, title: 'زبون دخل الدور بالـ QR', body: `#${t.no} ${t.name} · ${SERVICES[t.service].name}`, kind: 'info', at: now });
  fill(s, shop, now);
  return null;
}

export function checkIn(s: State, real: number) {
  const t = myTicket(s);
  if (!t || t.checkedIn) return null;
  const shop = shopById(s, t.shopId)!;
  const now = simNow(s, real);
  t.checkedIn = true;
  pushEvent(s, { to: 'customer', shopId: shop.id, title: 'سجلنا وصولك', body: 'استنى في المحل والحلاق هيناديك برقمك.', kind: 'ok', at: now });
  pushEvent(s, { to: 'shop', shopId: shop.id, title: 'زبون الأبليكيشن وصل', body: `#${t.no} ${t.name} موجود في المحل`, kind: 'ok', at: now });
  if (t.status === 'called' && t.chairIndex != null) startService(s, shop, t.chairIndex, t, now);
  fill(s, shop, now);
  return null;
}

export function late(s: State, real: number) {
  const t = myTicket(s);
  if (!t || t.status !== 'queued') return null;
  const shop = shopById(s, t.shopId)!;
  const q = shop.queue;
  const k = q.indexOf(t.id);
  if (k < 0 || k === q.length - 1) return 'إنت آخر واحد في الدور، مفيش حد وراك تتأخر عنه.';
  if (t.bumps >= 2) return 'استخدمت التأخير مرتين. لو هتتأخر أكتر الغي الحجز.';
  [q[k], q[k + 1]] = [q[k + 1], q[k]];
  t.bumps++;
  t.notifiedLeaveAt = null;
  const now = simNow(s, real);
  pushEvent(s, { to: 'customer', shopId: shop.id, title: 'تمام', body: 'أخّرناك دور واحد والحلاق عرف.', kind: 'info', at: now });
  pushEvent(s, { to: 'shop', shopId: shop.id, title: 'زبون هيتأخر', body: `#${t.no} ${t.name} اتأخر دور واحد`, kind: 'info', at: now });
  return null;
}

/** Cancel my ticket. Booking is free; no money is charged for leaving the queue. */
export function cancel(s: State, real: number) {
  const t = myTicket(s);
  if (!t || (t.status !== 'queued' && t.status !== 'called')) return null;
  const shop = shopById(s, t.shopId)!;
  const now = simNow(s, real);
  shop.queue = shop.queue.filter((id) => id !== t.id);
  shop.chairs.forEach((c) => {
    if (c.ticketId === t.id) { c.status = 'free'; c.ticketId = null; c.graceUntil = null; }
  });
  t.status = 'cancelled';
  t.deposit = 0;
  selectNextTicket(s, t.id);
  pushEvent(s, {
    to: 'customer', shopId: shop.id, title: 'اتلغى الحجز',
    body: 'خرجت من الدور. تقدر تحجز تاني في أي وقت.',
    kind: 'info', at: now,
  });
  pushEvent(s, { to: 'shop', shopId: shop.id, title: 'حجز اتلغى', body: `#${t.no} ${t.name} لغى، والدور اتحدث.`, kind: 'info', at: now });
  fill(s, shop, now);
  return null;
}

export function pay(s: State, real: number, a: { method: PayMethod; tip: number; stars: number; tags: string[]; comment: string }) {
  const t = myTicket(s);
  if (!t || t.status !== 'done') return null;
  const shop = shopById(s, t.shopId)!;
  // The money goes straight to the shop (cash or the shop's own numbers), never through احلقلي.
  if (!shopPayKeys(shop).includes(a.method)) return 'المحل ده مش بيقبل الطريقة دي. اختار طريقة تانية.';
  // Shops that turned it on give every 10th haircut free (the first service of the booking).
  const discount = isFreeVisitAt(s, shop) ? Math.min(t.price, priceOf(shop, t.service)) : 0;
  const total = t.price - discount + a.tip;
  const now = simNow(s, real);
  const sale = s.sales.find((x) => x.ticketId === t.id);
  // The customer says they paid; the shop confirms receiving the money by hand (no receipt is proof on its own).
  if (sale) { sale.method = a.method; sale.tip = a.tip; sale.confirmed = false; if (discount) sale.discount = discount; }
  t.status = 'paid';
  t.payment = { method: a.method, tip: a.tip, total, stars: a.stars, discount };
  if (a.stars > 0) {
    shop.rating = Math.round(((shop.rating * shop.reviewsCount + a.stars) / (shop.reviewsCount + 1)) * 100) / 100;
    shop.reviewsCount++;
    if (a.comment.trim() || a.tags.length)
      shop.reviews.unshift({ name: s.me.name || t.name, stars: a.stars, text: a.comment.trim(), tags: a.tags, at: now });
  }
  s.me.points += Math.round((t.price + a.tip) / 10);
  s.me.visits++;
  s.me.history.unshift({ shop: shop.name, service: ticketLabel(t), at: now, price: total, stars: a.stars });
  pushEvent(s, {
    to: 'shop', shopId: shop.id, title: `${t.name} بيقول دفع ${total} ج.م (${PAY_METHODS[a.method].name}) · أكّد إنك استلمت`,
    body: `#${t.no} ${t.name}${discount ? ` · الحلاقة العاشرة (خصم ${discount} ج.م)` : ''}${a.stars ? ` · تقييم ${a.stars} نجوم لـ ${t.barber}` : ''}`, kind: 'ok', at: now,
  });
  return null;
}

/** How many times the customer paid at this shop. */
export const visitsAt = (s: State, shop: Shop) => s.me.history.filter((h) => h.shop === shop.name).length;
/** The next paid visit at this shop is the 10th, 20th, ... and the shop gives that one free. */
export const isFreeVisitAt = (s: State, shop: Shop) => !!shop.loyalty10 && visitsAt(s, shop) % 10 === 9;

/* ---------------- shop subscription (see billing.ts) ---------------- */

/** Owner approves a plan: creates a pending invoice. The plan only changes after the provider confirms. */
export const planCheckout = (s: State, real: number, shopId: string, key: PlanKey, cycle: PlanCycle, autoRenew: boolean, approved: boolean) =>
  withShop(s, shopId, (shop, now) => { const r = checkout(s, shop, key, cycle, autoRenew, approved, now); return typeof r === 'string' ? r : null; }, real);
/** Sandbox stand-in for the payment provider's confirmation (a signed webhook in production). */
export const planSandboxResult = (s: State, real: number, shopId: string, invoiceId: string, ok: boolean) =>
  withShop(s, shopId, (shop, now) => {
    const e = settleInvoice(s, shop, invoiceId, ok, now);
    if (!e) pushEvent(s, { to: 'shop', shopId, title: ok ? 'اتدفع الاشتراك' : 'الدفع ماتمش', body: ok ? 'باقتك اتفعلت.' : 'جرّب تاني أو استخدم طريقة دفع تانية. باقتك ما اتغيرتش.', kind: ok ? 'ok' : 'warn', at: now });
    return e;
  }, real);
export const planCancelTrial = (s: State, real: number, shopId: string) => withShop(s, shopId, (shop, now) => cancelTrial(shop, now), real);
export const planAutoRenew = (s: State, real: number, shopId: string, on: boolean, approved: boolean) =>
  withShop(s, shopId, (shop, now) => setAutoRenew(shop, on, approved, now), real);
/** Admin sets the USD→EGP rate used for new invoices. */
export function adminSetFx(s: State, real: number, egpPerUsd: number) {
  if (s.me.role !== 'admin') return 'الصلاحية دي للإدارة بس.';
  if (!(egpPerUsd > 1 && egpPerUsd < 1000)) return 'اكتب سعر صحيح.';
  s.fx = { egpPerUsd: Math.round(egpPerUsd * 100) / 100, date: simNow(s, real) };
  return null;
}

/** Add or remove a shop from the customer's favorites. */
export function toggleFavorite(s: State, shopId: string) {
  const fav = s.me.favorites ?? [];
  s.me.favorites = fav.includes(shopId) ? fav.filter((x) => x !== shopId) : [...fav, shopId];
  return null;
}

/** The customer's real position (from the phone). Distances, walking time and the order of shops use it. */
export function setMyLocation(s: State, lat: number, lng: number) {
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return 'المكان مش مظبوط.';
  s.me.location = { lat, lng, label: 'مكانك دلوقتي' };
  s.me.locationSet = true;
  return null;
}

/** The customer picked an area (no location permission). */
export function setMyArea(s: State, label: string, lat: number, lng: number) {
  s.me.location = { lat, lng, label };
  s.me.locationSet = true;
  return null;
}

/** Remind the customer to book again after `days` days (null turns it off). */
export function setReminder(s: State, real: number, days: number | null) {
  s.me.reminderAt = days == null ? null : simNow(s, real) + days * 86400000;
  return null;
}

/** Book exactly what the customer booked last time. */
export function repeatLast(s: State, real: number) {
  const last = s.me.lastBooking;
  if (!last) return 'مفيش حجز قديم نكرره.';
  const shop = shopById(s, last.shopId);
  if (!shop) return 'المحل ده مبقاش موجود.';
  const members = last.members.map((m) => m.filter((k) => offered(shop).includes(k))).filter((m) => m.length);
  if (!members.length) return 'الخدمات دي مبقتش موجودة في المحل.';
  const pref = last.pref != null && shop.chairs[last.pref] ? last.pref : null;
  return book(s, real, { shopId: shop.id, service: members[0][0], members, pref, mode: last.mode });
}

export function dismissTicket(s: State) {
  const currentId = s.myTicketId;
  s.myTicketIds = (s.myTicketIds ?? (currentId ? [currentId] : [])).filter((id) => id !== currentId);
  selectNextTicket(s, currentId ?? undefined);
  return null;
}

/* ---------------- shop ---------------- */

function withShop(s: State, shopId: string, fn: (shop: Shop, now: number) => string | null, real: number) {
  const shop = shopById(s, shopId);
  if (!shop) return 'المحل مش موجود.';
  return fn(shop, simNow(s, real));
}

export const shopFinish = (s: State, real: number, shopId: string, ci: number) =>
  withShop(s, shopId, (shop, now) => {
    const c = shop.chairs[ci];
    if (c?.status !== 'busy') return null;
    finishChair(s, shop, ci, now);
    if (shop.autoAdvance) pullNext(s, shop, ci, now);
    return null;
  }, real);

export const shopStart = (s: State, real: number, shopId: string, ci: number) =>
  withShop(s, shopId, (shop, now) => (pullNext(s, shop, ci, now) ? null : 'مفيش زبون في الدور للكرسي ده.'), real);

export const shopToggleBreak = (s: State, real: number, shopId: string, ci: number) =>
  withShop(s, shopId, (shop, now) => {
    const c = shop.chairs[ci];
    if (c.status === 'free') c.status = 'off';
    else if (c.status === 'off') { c.status = 'free'; fill(s, shop, now); }
    return null;
  }, real);

export const shopArrived = (s: State, real: number, shopId: string, ci: number) =>
  withShop(s, shopId, (shop, now) => {
    const c = shop.chairs[ci];
    const t = c.ticketId ? s.tickets[c.ticketId] : undefined;
    if (c.status !== 'waiting' || !t) return null;
    t.checkedIn = true;
    startService(s, shop, ci, t, now);
    return null;
  }, real);

export const shopNoShow = (s: State, real: number, shopId: string, ci: number) =>
  withShop(s, shopId, (shop, now) => {
    const c = shop.chairs[ci];
    const t = c.ticketId ? s.tickets[c.ticketId] : undefined;
    if (c.status !== 'waiting' || !t) return null;
    c.status = 'free'; c.ticketId = null; c.graceUntil = null;
    t.status = 'no_show';
    if (t.isMine) {
      s.me.missed++;
      pushEvent(s, { to: 'customer', shopId: shop.id, title: 'الحلاق سجلك غياب', body: 'مجتش في المهلة، فالحجز اتلغى.', kind: 'warn', at: now });
    }
    fill(s, shop, now);
    return null;
  }, real);

export const shopRemove = (s: State, real: number, shopId: string, ticketId: string) =>
  withShop(s, shopId, (shop, now) => {
    const t = s.tickets[ticketId];
    if (!t || t.status !== 'queued') return null;
    shop.queue = shop.queue.filter((id) => id !== ticketId);
    t.status = 'cancelled';
    if (t.isMine) {
      t.deposit = 0;
      selectNextTicket(s, t.id);
      pushEvent(s, { to: 'customer', shopId: shop.id, title: 'المحل شالك من الدور', body: 'كلم المحل لو فيه حاجة غلط، أو احجز تاني.', kind: 'warn', at: now });
    }
    return null;
  }, real);

export const shopAddWalkIn = (s: State, real: number, shopId: string, service: ServiceKey, pref: number | null, name: string) =>
  withShop(s, shopId, (shop, now) => {
    const full = takeTickets(s, shop, 1, now, (title, body, kind) => pushEvent(s, { to: 'shop', shopId: shop.id, title, body, kind, at: now }));
    if (full) return full;
    const t = newTicket(s, shop, service, 'walk_in', { at: now, pref, name: name.trim() || undefined });
    shop.queue.push(t.id);
    pushEvent(s, { to: 'shop', shopId: shop.id, title: 'اتضاف للدور', body: `#${t.no} ${t.name} · ${SERVICES[service].name}`, kind: 'ok', at: now });
    fill(s, shop, now);
    return null;
  }, real);

export const shopUpdate = (
  s: State, real: number, shopId: string,
  patch: Partial<Pick<Shop, 'isOpen' | 'autoAdvance' | 'graceMin' | 'offer' | 'payTo' | 'loyalty10'>>,
) =>
  withShop(s, shopId, (shop, now) => {
    Object.assign(shop, patch);
    fill(s, shop, now);
    return null;
  }, real);

/** The shop confirms it received a payment (cash, transfer or card machine), with the amount and method. Confirming twice does nothing. */
export const shopConfirmPayment = (s: State, real: number, shopId: string, saleId: string, method: PayMethod, amount: number) =>
  withShop(s, shopId, (shop) => {
    const sale = s.sales.find((x) => x.id === saleId && x.shopId === shop.id);
    if (!sale) return 'العملية دي مش موجودة.';
    if (sale.method && sale.confirmed !== false) return null;
    if (!PAY_KEYS.includes(method)) return 'اختار طريقة الدفع.';
    if (!(amount >= 0 && amount < 100000)) return 'اكتب المبلغ صح.';
    sale.method = method;
    sale.received = Math.round(amount);
    sale.confirmed = true;
    return null;
  }, real);

export const MAX_PHOTOS = 6;

export const shopAddPhoto = (s: State, shopId: string, dataUrl: string) => {
  const shop = shopById(s, shopId);
  if (!shop) return 'المحل مش موجود.';
  shop.photos = shop.photos ?? [];
  if (shop.photos.length >= MAX_PHOTOS) return `أقصى عدد ${MAX_PHOTOS} صور. امسح صورة الأول.`;
  shop.photos.push(dataUrl);
  return null;
};

export const shopRemovePhoto = (s: State, shopId: string, index: number) => {
  const shop = shopById(s, shopId);
  if (shop?.photos) shop.photos.splice(index, 1);
  return null;
};

/* ---------------- admin / demo ---------------- */

export const adminSetVerified = (s: State, shopId: string, verified: boolean) => {
  if (s.me.role !== 'admin') return 'الصلاحية دي للإدارة بس.';
  const shop = shopById(s, shopId);
  if (shop) shop.verified = verified;
  return null;
};

export function setSpeed(s: State, real: number, speed: number) {
  const now = simNow(s, real);
  s.clock = { baseSim: now, baseReal: real, speed };
  return null;
}
