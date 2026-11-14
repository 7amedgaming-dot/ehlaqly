import { describe, expect, it } from 'vitest';
import { createInitialState } from './seed';
import { MIN, advance, estimate, shopById, simNow, travelMin, waitForNew } from './queue';
import { book, cancel, checkIn, joinAsWorker, late, login, logout, pay, registerOwner, shopAddWalkIn, shopFinish, shopNoShow } from './actions';
import { priceOf } from './catalog';
import type { State } from './types';

const T0 = Date.UTC(2026, 10, 13, 16, 40);

function fresh(): State {
  const s = createInitialState(T0);
  login(s, { name: 'تجربة', phone: '01000000000' });
  return s;
}
const s1 = (s: State) => shopById(s, 's1')!;
const at = (min: number) => T0 + min * MIN;

describe('wait estimation', () => {
  it('assigns queued tickets to the earliest free chair, per service duration', () => {
    const s = fresh();
    const shop = s1(s);
    // chairs free in 9, 18, 26 min; queue: عمر (hair 30) then حسن (beard 15)
    const e = estimate(s, shop, T0);
    const [omar, hassan] = shop.queue;
    expect(Math.round(e.starts[omar])).toBe(9);
    expect(Math.round(e.starts[hassan])).toBe(18);
    expect(Math.round(waitForNew(s, shop, null, T0))).toBe(26);
  });

  it('respects a preferred barber', () => {
    const s = fresh();
    const shop = s1(s);
    expect(Math.round(waitForNew(s, shop, 0, T0))).toBe(9 + 30); // chair 0 then عمر's 30 min
  });

  it('treats a closed shop as unavailable', () => {
    const s = fresh();
    s1(s).isOpen = false;
    expect(waitForNew(s, s1(s), null, T0)).toBe(Infinity);
  });
});

describe('booking flow', () => {
  it('books for free (no deposit) and notifies to leave at travel + 5 minutes', () => {
    const s = fresh();
    expect(book(s, T0, { shopId: 's1', service: 'hair', pref: null, mode: 'walk' })).toBeNull();
    expect(s.me.wallet).toBe(150);
    expect(s.tickets[s.myTicketId!].deposit).toBe(0);
    const t = s.tickets[s.myTicketId!];
    expect(t.status).toBe('queued');
    const tr = travelMin(s, s1(s), 'walk');
    // run time forward minute by minute until the notification fires
    let fired = -1;
    for (let m = 1; m <= 40 && fired < 0; m++) {
      advance(s, at(m));
      if (t.notifiedLeaveAt != null) fired = m;
    }
    expect(fired).toBeGreaterThan(0);
    const st = estimate(s, s1(s), at(fired)).starts[t.id] ?? 0;
    expect(st).toBeLessThanOrEqual(tr + 5);
  });

  it('books several services: time and price add up', () => {
    const s = fresh();
    const shop = s1(s);
    expect(book(s, T0, { shopId: 's1', service: 'hair', services: ['hair', 'wash'], pref: null, mode: 'walk' })).toBeNull();
    const t = s.tickets[s.myTicketId!];
    expect(t.services).toEqual(['hair', 'wash']);
    expect(t.durationMin).toBe(30 + 10);
    expect(t.price).toBe(priceOf(shop, 'hair') + priceOf(shop, 'wash'));
    expect(book(fresh(), T0, { shopId: 's1', service: 'hair', services: [], pref: null, mode: 'walk' })).toMatch(/خدمة/);
  });

  it('a group booking gives every person their own turn and their own services', () => {
    const s = fresh();
    const shop = s1(s);
    const before = shop.queue.length;
    expect(book(s, T0, { shopId: 's1', service: 'hair', members: [['hair', 'beard'], ['kids']], pref: null, mode: 'walk' })).toBeNull();
    expect(s.myTicketIds).toHaveLength(2);
    const [a, b] = s.myTicketIds!.map((id) => s.tickets[id]);
    expect(a.services ?? [a.service]).toEqual(['hair', 'beard']);
    expect(b.services ?? [b.service]).toEqual(['kids']);
    expect(a.price).toBe(priceOf(shop, 'hair') + priceOf(shop, 'beard'));
    expect(b.price).toBe(priceOf(shop, 'kids'));
    expect(a.no).not.toBe(b.no);
    expect(a.groupId).toBe(b.groupId);
    expect(shop.queue.length).toBe(before + 2);
    expect(book(fresh(), T0, { shopId: 's1', service: 'hair', members: [['hair'], []], pref: null, mode: 'walk' })).toMatch(/لكل فرد/);
  });

  it('refuses a second booking while one is active', () => {
    const s = fresh();
    book(s, T0, { shopId: 's1', service: 'hair', pref: null, mode: 'walk' });
    expect(book(s, T0, { shopId: 's2', service: 'hair', pref: null, mode: 'walk' })).toMatch(/حجز شغال/);
  });

  it('calls the customer with a grace period, then serves them after check-in, then takes payment', () => {
    const s = fresh();
    s1(s).queue = []; // empty queue so I am next
    book(s, T0, { shopId: 's1', service: 'beard', pref: null, mode: 'walk' });
    const t = s.tickets[s.myTicketId!];
    advance(s, at(10)); // chair 0 frees at 9 min
    expect(t.status).toBe('called');
    checkIn(s, at(11));
    expect(t.status).toBe('serving');
    advance(s, at(40));
    expect(t.status).toBe('done');
    expect(pay(s, at(41), { method: 'cash', tip: 10, stars: 5, tags: [], comment: 'تمام' })).toBeNull();
    expect(t.status).toBe('paid');
    expect(t.payment!.total).toBe(t.price + 10);
    expect(s.me.visits).toBe(7);
  });

  it('moves a no-arrival to the back once, then marks no-show on the second miss', () => {
    const s = fresh();
    s1(s).queue = [];
    book(s, T0, { shopId: 's1', service: 'beard', pref: null, mode: 'walk' });
    const t = s.tickets[s.myTicketId!];
    advance(s, at(10));
    expect(t.status).toBe('called');
    advance(s, at(60)); // grace expires → back to queue → called again → expires again
    expect(t.graceUsed).toBe(true);
    advance(s, at(200));
    expect(t.status).toBe('no_show');
    expect(s.me.missed).toBe(1);
  });

  it('cancelling costs nothing and frees the place in the queue', () => {
    const a = fresh();
    a.shops[0].queue = [];
    book(a, T0, { shopId: 's1', service: 'hair', pref: null, mode: 'car' });
    const id = a.myTicketId!;
    cancel(a, T0);
    expect(a.me.wallet).toBe(150);
    expect(a.tickets[id].status).toBe('cancelled');
    expect(a.shops[0].queue).not.toContain(id);
    expect(a.myTicketId).toBeNull();
  });

  it('lets the customer move back one place, at most twice', () => {
    const s = fresh();
    book(s, T0, { shopId: 's1', service: 'hair', pref: null, mode: 'walk' });
    shopAddWalkIn(s, T0, 's1', 'beard', null, 'زبون 1');
    shopAddWalkIn(s, T0, 's1', 'beard', null, 'زبون 2');
    shopAddWalkIn(s, T0, 's1', 'beard', null, 'زبون 3');
    const q = () => s1(s).queue;
    const id = s.myTicketId!;
    const i0 = q().indexOf(id);
    expect(late(s, T0)).toBeNull();
    expect(q().indexOf(id)).toBe(i0 + 1);
    expect(late(s, T0)).toBeNull();
    expect(late(s, T0)).toMatch(/مرتين/);
  });
});

describe('sign-up', () => {
  it('customer signs up with name and phone only', () => {
    const s = createInitialState(T0);
    login(s, { name: ' أحمد ', phone: '01012345678' });
    expect(s.me).toMatchObject({ loggedIn: true, role: 'customer', name: 'أحمد', shopId: null });
  });

  it('shop owner registers an unverified shop with chairs and own prices', () => {
    const s = createInitialState(T0);
    const before = s.shops.length;
    const err = registerOwner(s, T0, {
      name: 'سامي', phone: '01111111111',
      shop: { shopName: 'صالون سامي', area: 'المعادي', lat: 29.96, lng: 31.25, hours: '12 ظ – 12 بالليل', barbers: ['سامي', 'وائل', ' '], ownerChair: 0, prices: { hair: 70 } },
    });
    expect(err).toBeNull();
    const shop = s.shops[before];
    expect(shop.verified).toBe(false);
    expect(shop.chairs.map((c) => c.barber)).toEqual(['سامي', 'وائل']);
    expect(shop.prices?.hair).toBe(70);
    expect(s.me).toMatchObject({ role: 'barber', staffRole: 'owner', shopId: shop.id });
    expect(shop.inviteCode).toMatch(/^[A-Z]{2}\d{4}$/);
  });

  it('worker joins with the invite code and gets a chair', () => {
    const s = createInitialState(T0);
    const shop = s1(s);
    expect(joinAsWorker(s, T0, { name: 'رامي', phone: '01222222222', code: 'nope' })).toMatch(/الكود/);
    expect(joinAsWorker(s, T0, { name: 'رامي', phone: '01222222222', code: shop.inviteCode.toLowerCase() })).toBeNull();
    expect(s.me).toMatchObject({ role: 'barber', staffRole: 'worker', shopId: 's1', chairIndex: 3 });
    expect(shop.chairs[3]).toMatchObject({ barber: 'رامي', status: 'off' });
    logout(s);
    expect(s.me).toMatchObject({ loggedIn: false, role: null, shopId: null });
  });
});

describe('shop actions', () => {
  it('finishing a chair records a sale and seats the next customer', () => {
    const s = fresh();
    const before = s.sales.filter((x) => x.shopId === 's1').length;
    shopFinish(s, T0, 's1', 0);
    expect(s.sales.filter((x) => x.shopId === 's1').length).toBe(before + 1);
    expect(s1(s).chairs[0].status).toBe('busy'); // عمر seated automatically
  });

  it('no-show from the dashboard frees the chair', () => {
    const s = fresh();
    s1(s).queue = [];
    book(s, T0, { shopId: 's1', service: 'hair', pref: null, mode: 'walk' });
    advance(s, at(10));
    const ci = s1(s).chairs.findIndex((c) => c.status === 'waiting');
    expect(ci).toBeGreaterThanOrEqual(0);
    shopNoShow(s, at(11), 's1', ci);
    expect(s.tickets[s.myTicketId!].status).toBe('no_show');
  });

  it('demo speed keeps simulated time continuous', () => {
    const s = fresh();
    const before = simNow(s, at(1));
    s.clock = { baseSim: before, baseReal: at(1), speed: 60 };
    expect(simNow(s, at(1) + 1000)).toBe(before + 60_000);
  });
});
