import { describe, expect, it } from 'vitest';
import { createInitialState } from './seed';
import { MIN, advance, shopById } from './queue';
import { book, cancel, checkIn, dismissTicket, joinQr, login, pay, planCheckout, planSandboxResult, registerOwner, shopAddWalkIn, shopConfirmPayment } from './actions';
import { isConfirmed, saleTotal } from './catalog';
import { DAY, addPeriod, checkout, monthKey, quote, settleInvoice, subState, ticketLimit, usedThisMonth } from './billing';
import type { State } from './types';

const T0 = Date.UTC(2026, 10, 13, 16, 40);
const at = (min: number) => T0 + min * MIN;

function fresh(): State {
  const s = createInitialState(T0);
  login(s, { name: 'تجربة', phone: '01000000000' });
  return s;
}
/** Shop 1 on «محل بسيط» (500 tickets) with `used` already taken this month. */
function nearLimit(s: State, used: number) {
  const shop = shopById(s, 's1')!;
  shop.sub = { plan: 'start', cycle: 'month', status: 'active', periodEnd: T0 + 20 * DAY, autoRenew: false };
  shop.usage = { month: monthKey(T0), count: used };
  shop.nextArrivalAt = Number.MAX_SAFE_INTEGER; // no simulated walk-ins in these tests
  return shop;
}

describe('ticket limit', () => {
  it('counts one ticket per person, from the app, QR and the shop, once each', () => {
    const s = fresh();
    const shop = nearLimit(s, 0);
    expect(book(s, T0, { shopId: 's1', service: 'hair', members: [['hair', 'beard'], ['kids']], pref: null, mode: 'walk' })).toBeNull();
    expect(usedThisMonth(shop, T0)).toBe(2); // two people = two tickets, even with two services for the first
    expect(shopAddWalkIn(s, T0, 's1', 'hair', null, '')).toBeNull();
    expect(usedThisMonth(shop, T0)).toBe(3);
    const other = fresh();
    const shop2 = nearLimit(other, 0);
    expect(joinQr(other, T0, { shopId: 's1', name: 'زبون', phone: '', service: 'beard' })).toBeNull();
    expect(usedThisMonth(shop2, T0)).toBe(1);
  });

  it('a retried booking (same request id) is not created or counted twice', () => {
    const s = fresh();
    const shop = nearLimit(s, 0);
    const req = { shopId: 's1', service: 'hair' as const, pref: null, mode: 'walk' as const, requestId: 'req-1' };
    expect(book(s, T0, req)).toBeNull();
    const tickets = Object.keys(s.tickets).length;
    expect(book(s, T0, req)).toBeNull();
    expect(Object.keys(s.tickets).length).toBe(tickets);
    expect(usedThisMonth(shop, T0)).toBe(1);
  });

  it('a cancelled ticket stays counted', () => {
    const s = fresh();
    const shop = nearLimit(s, 0);
    book(s, T0, { shopId: 's1', service: 'hair', pref: null, mode: 'walk' });
    cancel(s, at(1));
    dismissTicket(s);
    expect(usedThisMonth(shop, T0)).toBe(1);
  });

  it('stops new tickets at the limit from every source, but current turns keep moving', () => {
    const s = fresh();
    const shop = nearLimit(s, 500);
    const queued = shop.queue.length;
    expect(book(s, T0, { shopId: 's1', service: 'hair', pref: null, mode: 'walk' })).not.toBeNull();
    expect(shopAddWalkIn(s, T0, 's1', 'hair', null, '')).toMatch(/حد باقتك/);
    expect(joinQr(s, T0, { shopId: 's1', name: 'زبون', phone: '', service: 'beard' })).not.toBeNull();
    expect(shop.queue.length).toBe(queued);
    expect(usedThisMonth(shop, T0)).toBe(500);
    advance(s, at(30)); // chairs finish and the existing queue is still served
    expect(shop.queue.length).toBeLessThan(queued);
  });

  it('refuses a whole group that does not fit, and creates none of it', () => {
    const s = fresh();
    const shop = nearLimit(s, 498);
    const before = Object.keys(s.tickets).length;
    expect(book(s, T0, { shopId: 's1', service: 'hair', members: [['hair'], ['hair'], ['kids']], pref: null, mode: 'walk' })).not.toBeNull();
    expect(Object.keys(s.tickets).length).toBe(before);
    expect(usedThisMonth(shop, T0)).toBe(498);
    expect(book(s, T0, { shopId: 's1', service: 'hair', members: [['hair'], ['kids']], pref: null, mode: 'walk' })).toBeNull();
    expect(usedThisMonth(shop, T0)).toBe(500);
  });

  it('warns the shop at 80% and 95%', () => {
    const s = fresh();
    nearLimit(s, 399);
    shopAddWalkIn(s, T0, 's1', 'hair', null, '');
    expect(s.events.some((e) => e.to === 'shop' && e.title.includes('80%'))).toBe(true);
    nearLimit(s, 474);
    shopAddWalkIn(s, T0, 's1', 'hair', null, '');
    expect(s.events.some((e) => e.to === 'shop' && e.title.includes('قرّبت'))).toBe(true);
  });

  it('resets every month, also on a yearly plan', () => {
    const s = fresh();
    const shop = nearLimit(s, 500);
    shop.sub = { plan: 'start', cycle: 'year', status: 'active', periodEnd: T0 + 300 * DAY, autoRenew: false };
    const nextMonth = Date.UTC(2026, 11, 2, 12);
    expect(usedThisMonth(shop, nextMonth)).toBe(0);
    expect(ticketLimit(shop, nextMonth)).toBe(500);
  });
});

describe('subscription', () => {
  it('a new shop gets a 7-day trial, then cannot add tickets until it subscribes', () => {
    const s = createInitialState(T0);
    registerOwner(s, T0, { name: 'صاحب', phone: '01111111111', shop: { shopName: 'محل', area: 'شبرا', lat: 30, lng: 31, hours: '', barbers: ['أ'], ownerChair: 0, prices: { hair: 50 } } });
    const shop = s.shops[s.shops.length - 1];
    expect(subState(shop.sub, T0)).toBe('trial');
    expect(shopAddWalkIn(s, T0, shop.id, 'hair', null, '')).toBeNull();
    expect(subState(shop.sub, T0 + 8 * DAY)).toBe('ended');
    expect(ticketLimit(shop, T0 + 8 * DAY)).toBe(0);
  });

  it('yearly costs 10 months for 12, with the EGP amount and the rate saved on the invoice', () => {
    const s = fresh();
    s.fx = { egpPerUsd: 68, date: T0 }; // Previously saved rates do not affect new invoices.
    const q = quote(s, 'pro', 'year', T0);
    expect(q.usd).toBe(200);
    expect(q.egp).toBe(10000);
    expect(q.periodEnd).toBe(addPeriod(T0, 'year'));
    expect(quote(s, 'chain', 'year', T0).usd).toBe(1000);
  });

  it('needs approval, changes nothing until the provider confirms, and a repeated confirmation does nothing', () => {
    const s = fresh();
    s.fx = { egpPerUsd: 68, date: T0 }; // Previously saved rates do not affect new invoices.
    const shop = nearLimit(s, 0);
    expect(checkout(s, shop, 'pro', 'month', true, false, T0)).toMatch(/توافق/);
    expect(planCheckout(s, T0, 's1', 'pro', 'month', true, true)).toBeNull();
    const inv = s.invoices!.find((i) => i.status === 'pending')!;
    expect(inv.egpPerUsd).toBe(50);
    expect(shop.sub!.plan).toBe('start'); // not changed yet
    // retrying checkout does not make a second invoice
    planCheckout(s, T0, 's1', 'pro', 'month', true, true);
    expect(s.invoices!.filter((i) => i.status === 'pending').length).toBe(1);
    // a failed payment leaves the plan alone
    expect(planSandboxResult(s, T0, 's1', inv.id, false)).toBeNull();
    expect(inv.status).toBe('failed');
    expect(shop.sub!.plan).toBe('start');
    // pay again: new invoice, provider confirms twice
    planCheckout(s, T0, 's1', 'pro', 'month', true, true);
    const inv2 = s.invoices!.find((i) => i.status === 'pending')!;
    settleInvoice(s, shop, inv2.id, true, T0);
    const end = shop.sub!.periodEnd;
    settleInvoice(s, shop, inv2.id, true, T0 + DAY);
    expect(shop.sub!.plan).toBe('pro');
    expect(shop.sub!.periodEnd).toBe(end);
    expect(ticketLimit(shop, T0)).toBe(2000);
  });
});

describe('paying the shop', () => {
  it('a transfer counts only after the shop confirms it; confirming twice changes nothing', () => {
    const s = fresh();
    const shop = nearLimit(s, 0);
    shop.queue = [];
    shop.chairs.forEach((c) => { c.status = 'free'; c.ticketId = null; c.endsAt = null; });
    book(s, T0, { shopId: 's1', service: 'beard', pref: null, mode: 'walk' });
    const t = s.tickets[s.myTicketId!];
    checkIn(s, at(1));
    advance(s, at(30));
    expect(pay(s, at(31), { method: 'vodafone_cash', tip: 5, stars: 0, tags: [], comment: '' })).toBeNull();
    const sale = s.sales.find((x) => x.ticketId === t.id)!;
    expect(isConfirmed(sale)).toBe(false);
    expect(shopConfirmPayment(s, at(32), 's1', sale.id, 'vodafone_cash', saleTotal(sale))).toBeNull();
    expect(isConfirmed(sale)).toBe(true);
    expect(sale.received).toBe(t.price + 5);
    expect(shopConfirmPayment(s, at(33), 's1', sale.id, 'cash', 1)).toBeNull();
    expect(sale.method).toBe('vodafone_cash');
    expect(sale.received).toBe(t.price + 5);
  });
});
