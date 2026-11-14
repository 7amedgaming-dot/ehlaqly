/** User actions (customer, shop, admin). Each mutates the state and returns an error message or null. */
import type { PayMethod, ServiceKey, Shop, State, TravelMode } from './types';
import { SERVICES, ticketLabel } from './catalog';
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
export function login(s: State, a: { name: string; phone: string }) {
  s.me.loggedIn = true;
  s.me.role = 'customer';
  s.me.name = a.name.trim();
  s.me.phone = a.phone.trim();
  s.me.shopId = null;
  s.me.staffRole = null;
  s.me.chairIndex = null;
  return null;
}
export function logout(s: State) {
  Object.assign(s.me, { loggedIn: false, role: null, shopId: null, staffRole: null, chairIndex: null });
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
  s.shops.push(shop);
  Object.assign(s.me, {
    loggedIn: true, role: 'barber', name: a.name.trim(), phone: a.phone.trim(),
    shopId: id, staffRole: 'owner', chairIndex: a.shop.ownerChair,
  });
  pushEvent(s, { to: 'shop', shopId: id, title: 'محلك اتسجل', body: 'هيظهر للزباين بعد ما فريق احلقلي يراجعه.', kind: 'ok', at: simNow(s, real) });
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
  Object.assign(s.me, {
    loggedIn: true, role: 'barber', name, phone: a.phone.trim(), shopId: shop.id, staffRole: 'worker', chairIndex: ci,
  });
  pushEvent(s, { to: 'shop', shopId: shop.id, title: 'صنايعي جديد انضم', body: `${name} انضم للمحل.`, kind: 'ok', at: simNow(s, real) });
  return null;
}

export function book(
  s: State, real: number,
  a: { shopId: string; service: ServiceKey; services?: ServiceKey[]; people?: number; members?: ServiceKey[][]; pref: number | null; mode: TravelMode },
) {
  if (!s.me.loggedIn) return 'لازم تسجل دخول الأول.';
  if (hasActiveTicket(s)) return 'عندك حجز شغال بالفعل.';
  const shop = shopById(s, a.shopId);
  if (!shop) return 'المحل مش موجود.';
  if (!shop.isOpen) return 'المحل مقفول دلوقتي.';
  if (a.members?.some((services) => !services.length)) return 'اختار خدمة لكل فرد.';
  if (!a.members && a.services && !a.services.length) return 'اختار خدمة واحدة على الأقل.';
  const now = simNow(s, real);
  const orders = a.members?.length ? a.members : Array.from({ length: Math.max(1, a.people ?? 1) }, () => a.services?.length ? a.services : [a.service]);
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
  const total = t.price + a.tip;
  if (a.method === 'app_wallet') {
    if (s.me.wallet < total) return 'رصيد المحفظة مش كفاية. اختار طريقة دفع تانية.';
    s.me.wallet -= total;
  }
  const now = simNow(s, real);
  const sale = s.sales.find((x) => x.ticketId === t.id);
  if (sale) { sale.method = a.method; sale.tip = a.tip; }
  t.status = 'paid';
  t.payment = { method: a.method, tip: a.tip, total, stars: a.stars };
  if (a.stars > 0) {
    shop.rating = Math.round(((shop.rating * shop.reviewsCount + a.stars) / (shop.reviewsCount + 1)) * 100) / 100;
    shop.reviewsCount++;
    if (a.comment.trim() || a.tags.length)
      shop.reviews.unshift({ name: s.me.name || t.name, stars: a.stars, text: a.comment.trim(), tags: a.tags, at: now });
  }
  s.me.points += Math.round((t.price + a.tip) / 10);
  s.me.visits++;
  s.me.history.unshift({ shop: shop.name, service: ticketLabel(t), at: now, price: t.price + a.tip, stars: a.stars });
  pushEvent(s, {
    to: 'shop', shopId: shop.id, title: `اتدفع ${t.price + a.tip} ج.م`,
    body: `#${t.no} ${t.name}${a.stars ? ` · تقييم ${a.stars} نجوم لـ ${t.barber}` : ''}`, kind: 'ok', at: now,
  });
  return null;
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
    const t = newTicket(s, shop, service, 'walk_in', { at: now, pref, name: name.trim() || undefined });
    shop.queue.push(t.id);
    pushEvent(s, { to: 'shop', shopId: shop.id, title: 'اتضاف للدور', body: `#${t.no} ${t.name} · ${SERVICES[service].name}`, kind: 'ok', at: now });
    fill(s, shop, now);
    return null;
  }, real);

export const shopUpdate = (
  s: State, real: number, shopId: string,
  patch: Partial<Pick<Shop, 'isOpen' | 'autoAdvance' | 'graceMin'>>,
) =>
  withShop(s, shopId, (shop, now) => {
    Object.assign(shop, patch);
    fill(s, shop, now);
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
  const shop = shopById(s, shopId);
  if (shop) shop.verified = verified;
  return null;
};

export function setSpeed(s: State, real: number, speed: number) {
  const now = simNow(s, real);
  s.clock = { baseSim: now, baseReal: real, speed };
  return null;
}
