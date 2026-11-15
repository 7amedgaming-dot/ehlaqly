/** Demo data: 6 barbershops around Maadi, Cairo, with live chairs, queues and today's sales. */
import type { Review, Shop, State } from './types';
import { HOME, MAIN_KEYS, SERVICE_KEYS, SERVICES } from './catalog';
import { MIN, newTicket, pick, rnd } from './queue';
import { monthKey } from './billing';

export const SCHEMA = 9;

interface ShopDef {
  id: string; slug: string; name: string; area: string; dist: number; ang: number; rating: number; reviewsCount: number;
  barbers: string[]; pm: number; offer?: string; hours: string; off?: number[]; reviews: Review[];
}

const DEF: ShopDef[] = [
  { id: 's1', slug: 'el-osta', name: 'صالون الأسطى', area: 'شارع 9، المعادي', dist: 0.6, ang: -30, rating: 4.8, reviewsCount: 312,
    barbers: ['عم سيد', 'كريم', 'حمادة'], pm: 1, offer: 'خصم 20% من 12 لـ 3 الضهر', hours: '10 ص – 1 بعد نص الليل',
    reviews: [{ name: 'أحمد ع.', stars: 5, text: 'كريم إيده تتلف في حرير، والمعاد كان مظبوط بالدقيقة.' }, { name: 'يوسف م.', stars: 4, text: 'المكان نضيف، بس الزحمة بالليل كبيرة.' }] },
  { id: 's2', slug: 'hallaq-el-7etta', name: 'حلاق الحتة', area: 'شارع 77، المعادي', dist: 0.9, ang: 150, rating: 4.5, reviewsCount: 128,
    barbers: ['أبو علي'], pm: 0.7, hours: '11 ص – 12 بالليل',
    reviews: [{ name: 'محمود س.', stars: 5, text: 'أبو علي من 20 سنة وعارف شغله.' }, { name: 'عمر ح.', stars: 4, text: 'سعر حلو جدًا.' }] },
  { id: 's3', slug: 'beit-el-hela2a', name: 'بيت الحلاقة', area: 'دجلة، المعادي', dist: 1.4, ang: 40, rating: 4.6, reviewsCount: 204,
    barbers: ['مينا', 'شادي'], pm: 0.9, offer: 'الطفل التاني ببلاش يوم الجمعة', hours: '12 ظ – 12 بالليل',
    reviews: [{ name: 'بيتر ن.', stars: 5, text: 'مينا ممتاز في الدقن.' }, { name: 'زياد ك.', stars: 4, text: 'كويس بس مفيش ركنة.' }] },
  { id: 's4', slug: 'fade-studio', name: 'ستوديو فيد', area: 'شارع النصر', dist: 1.8, ang: -140, rating: 4.9, reviewsCount: 540,
    barbers: ['زياد', 'عمرو', 'يوسف', 'باسم'], pm: 1.4, hours: '1 ظ – 2 بعد نص الليل',
    reviews: [{ name: 'سيف أ.', stars: 5, text: 'أحسن فيد في المعادي.' }, { name: 'مازن ر.', stars: 5, text: 'غالي شوية بس يستاهل.' }] },
  { id: 's5', slug: 'el-nogoom', name: 'صالون النجوم', area: 'زهراء المعادي', dist: 3.4, ang: -60, rating: 4.3, reviewsCount: 96,
    barbers: ['حسن', 'طارق', 'وليد'], pm: 0.85, hours: '10 ص – 11 بالليل',
    reviews: [{ name: 'علي ف.', stars: 4, text: 'شغل كويس.' }, { name: 'أنس م.', stars: 4, text: 'محتاجين تكييف أحسن.' }] },
  { id: 's6', slug: 'the-gentleman', name: 'ذا جنتلمان', area: 'كورنيش المعادي', dist: 4.3, ang: 120, rating: 4.7, reviewsCount: 410,
    barbers: ['آدم', 'نادر', 'سامح', 'رامي', 'هشام'], pm: 1.6, off: [4], hours: '12 ظ – 1 بعد نص الليل',
    reviews: [{ name: 'شريف ل.', stars: 5, text: 'تجربة كاملة، قهوة وتنظيف بشرة.' }, { name: 'خالد ط.', stars: 4, text: 'الحجز بالأبليكيشن وفر عليا ساعة.' }] },
];

export const DEF_IDS = DEF.map((d) => d.id);

const EXTRA_REVIEWS: Review[] = [
  { name: 'كريم ه.', stars: 5, text: 'حجزت من البيت ونزلت على الإشعار، قعدت على الكرسي على طول.', tags: ['التزام بالمعاد'] },
  { name: 'مصطفى ج.', stars: 4, text: 'الحلاقة حلوة والسعر مناسب.', tags: ['السعر مناسب'] },
  { name: 'إسلام ع.', stars: 5, text: 'المكان نضيف والحلاق محترم.', tags: ['نضافة المكان', 'أسلوب الحلاق'] },
  { name: 'حسام ف.', stars: 3, text: 'اتأخروا عليا شوية بس الشغل كويس.' },
  { name: 'زياد م.', stars: 5, text: '', tags: ['حلاقة مظبوطة'] },
];

/** Demo shops: their own transfer numbers (made up), whether they give the free 10th haircut, and their plan. */
export function demoShopExtras(id: string, slug: string, chairs: number, pm: number, now: number): Pick<Shop, 'payTo' | 'loyalty10' | 'sub'> {
  return {
    payTo: { vodafone: `0100000000${id.slice(1)}`, instapay: `${slug.replace(/[^a-z]/g, '')}@instapay`, card: pm >= 1 },
    loyalty10: id === 's1' || id === 's3',
    sub: { plan: chairs >= 4 ? 'chain' : chairs >= 2 ? 'pro' : 'start', cycle: 'month', status: 'active', periodEnd: now + 10 * 86400000, autoRenew: true, renewApprovedAt: now - 20 * 86400000 },
  };
}

export function createInitialState(real: number, seed = 20261113): State {
  const now = real;
  const s: State = {
    schema: SCHEMA,
    version: 1,
    seed,
    seq: 0,
    clock: { baseSim: real, baseReal: real, speed: 1 },
    lastSim: now,
    shops: [],
    tickets: {},
    sales: [],
    events: [],
    me: {
      loggedIn: false, role: null, name: '', phone: '', phoneVerified: false, shopId: null, staffRole: null, chairIndex: null, wallet: 0, points: 340, visits: 6, missed: 0,
      history: [
        { shop: 'صالون الأسطى', service: 'شعر ودقن', at: now - 21 * 86400000, price: 110, stars: 5 },
        { shop: 'ستوديو فيد', service: 'قص شعر', at: now - 43 * 86400000, price: 110, stars: 4 },
        { shop: 'صالون الأسطى', service: 'قص شعر', at: now - 65 * 86400000, price: 80, stars: 5 },
      ],
      location: { ...HOME },
    },
    myTicketId: null,
    myTicketIds: [],
    accounts: [],
  };

  for (const d of DEF) {
    const rad = (d.ang * Math.PI) / 180;
    const shop: Shop = {
      id: d.id, slug: d.slug, name: d.name, area: d.area,
      lat: HOME.lat + (d.dist * Math.sin(rad)) / 111,
      lng: HOME.lng + (d.dist * Math.cos(rad)) / (111 * Math.cos((HOME.lat * Math.PI) / 180)),
      rating: d.rating, reviewsCount: d.reviewsCount, priceMultiplier: d.pm, offer: d.offer, hours: d.hours,
      ...demoShopExtras(d.id, d.slug, d.barbers.length, d.pm, now),
      verified: true, inviteCode: `${d.slug.replace(/[^a-z]/g, '').slice(0, 4).toUpperCase()}26`, isOpen: true, autoAdvance: true, depositAmount: 0, graceMin: 5,
      nextNo: 20 + Math.floor(rnd(s) * 40),
      nextArrivalAt: now + (3 + rnd(s) * 15) * MIN,
      chairs: d.barbers.map((b, i) => ({
        barber: b, commissionPct: 40, status: (d.off ?? []).includes(i) ? 'off' : 'free', ticketId: null, endsAt: null, graceUntil: null,
      })),
      queue: [],
      reviews: [...d.reviews, ...EXTRA_REVIEWS.slice(d.id.charCodeAt(1) % 3, (d.id.charCodeAt(1) % 3) + 3)]
        .map((r, i) => ({ ...r, at: now - (i * 4 + 1) * 86400000 })),
    };
    s.shops.push(shop);

    const seat = (ci: number, service: (typeof SERVICE_KEYS)[number], remainingMin: number, name?: string) => {
      const t = newTicket(s, shop, service, 'walk_in', { at: now - 20 * MIN, name });
      const c = shop.chairs[ci];
      c.status = 'busy';
      c.ticketId = t.id;
      c.endsAt = now + remainingMin * MIN;
      t.status = 'serving';
      t.startedAt = c.endsAt - SERVICES[service].durationMin * MIN;
      t.chairIndex = ci;
      t.barber = c.barber;
    };

    if (d.id === 's1') {
      seat(0, 'both', 9, 'مصطفى');
      seat(1, 'hair', 18, 'إسلام');
      seat(2, 'hair', 26, 'عبدالله');
      shop.queue.push(newTicket(s, shop, 'hair', 'app', { at: now - 10 * MIN, name: 'عمر' }).id);
      shop.queue.push(newTicket(s, shop, 'beard', 'walk_in', { at: now - 5 * MIN, name: 'حسن' }).id);
    } else {
      shop.chairs.forEach((c, i) => {
        if (c.status === 'free' && rnd(s) < 0.8) {
          const k = pick(s, MAIN_KEYS);
          seat(i, k, Math.max(2, Math.round(rnd(s) * SERVICES[k].durationMin)));
        }
      });
      const qn = Math.floor(rnd(s) * (shop.chairs.length + 2));
      for (let i = 0; i < qn; i++) shop.queue.push(newTicket(s, shop, pick(s, MAIN_KEYS), rnd(s) < 0.45 ? 'app' : 'walk_in', { at: now - i * MIN }).id);
    }

    // earlier sales today
    const n = d.id === 's1' ? 11 : 4 + Math.floor(rnd(s) * 8);
    for (let i = 0; i < n; i++) {
      const k = pick(s, MAIN_KEYS);
      const t = newTicket(s, shop, k, rnd(s) < 0.45 ? 'app' : 'walk_in', { at: now - (n - i) * 42 * MIN });
      const barber = pick(s, d.barbers);
      t.status = 'paid';
      t.barber = barber;
      t.finishedAt = now - (n - i) * 40 * MIN;
      s.seq++;
      s.sales.push({
        id: `sale${s.seq}`, shopId: shop.id, ticketId: t.id, at: t.finishedAt, name: t.name, service: k, barber,
        price: t.price, tip: rnd(s) < 0.3 ? 10 : 0,
        method: rnd(s) < 0.55 ? 'cash' : pick(s, ['vodafone_cash', 'card', 'instapay'] as const),
        source: t.source,
      });
    }
  }
  for (const shop of s.shops) {
    shop.usage = { month: monthKey(now), count: Object.values(s.tickets).filter((t) => t.shopId === shop.id).length };
  }
  return s;
}

/**
 * The sample shops are for trying the app locally only. On the live site they are removed, with
 * everything linked to them, so customers only ever see real shops. Set NEXT_PUBLIC_DEMO_SHOPS=1 to keep them.
 */
export const SHOW_DEMO_SHOPS = process.env.NEXT_PUBLIC_DEMO_SHOPS === '1';
export function stripDemoShops(s: State) {
  const ids = new Set(DEF_IDS);
  const names = new Set(DEF.map((d) => d.name));
  if (!s.shops.some((x) => ids.has(x.id)) && !s.me.history.some((h) => names.has(h.shop))) return false;
  s.shops = s.shops.filter((x) => !ids.has(x.id));
  for (const [id, t] of Object.entries(s.tickets)) if (ids.has(t.shopId)) delete s.tickets[id];
  s.sales = s.sales.filter((x) => !ids.has(x.shopId));
  s.events = s.events.filter((e) => !ids.has(e.shopId));
  s.myTicketIds = (s.myTicketIds ?? []).filter((id) => s.tickets[id]);
  if (s.myTicketId && !s.tickets[s.myTicketId]) s.myTicketId = null;
  s.me.history = s.me.history.filter((h) => !names.has(h.shop));
  s.me.favorites = (s.me.favorites ?? []).filter((id) => !ids.has(id));
  if (s.me.lastBooking && ids.has(s.me.lastBooking.shopId)) s.me.lastBooking = null;
  s.accounts = (s.accounts ?? []).filter((a) => !a.shopId || !ids.has(a.shopId));
  if (s.me.shopId && ids.has(s.me.shopId)) Object.assign(s.me, { loggedIn: false, role: null, shopId: null, staffRole: null, chairIndex: null });
  s.version++;
  return true;
}
