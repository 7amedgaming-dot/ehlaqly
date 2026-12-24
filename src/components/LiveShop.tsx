'use client';
import { fmtCode, uiLocale } from '@/lib/i18n';
import Image from 'next/image';
import Link from 'next/link';
import { usePrefs } from '@/lib/prefs-context';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePoll } from '@/lib/poll';
import { canReach, cleanStep, type BookStep } from '@/lib/booking-steps';
import { useRouter } from 'next/navigation';
import { call, callOr, guestSignIn, hasSession, myProfile, type RpcName } from '@/lib/sb';
import { errorCode } from '@/lib/errors';
import { MAX_PEOPLE } from '@/lib/catalog';
import { PHONE_RE } from '@/lib/format';
import Icon from '@/components/Icon';
import LiveReviews from '@/components/LiveReviews';
import { BookingSteps } from '@/components/shop/BookingSteps';
import { ShopBarbers, ShopFacts, ShopPrices } from '@/components/shop/ShopSections';
import { Stamps, useLoyaltyText, type LoyaltyRule } from '@/components/LoyaltyCard';
import { hourWords, type DayHours } from '@/components/barber/HoursEditor';
import { FavButton, type Barber } from '@/components/Favorites';
import { rememberRef } from '@/lib/referral';
import { parseAgain } from '@/lib/rebook';
import { kmBetween, opensLabel } from '@/lib/shop-filters';
import { fmtDist } from '@/lib/format';
import { useOptionalSession } from '@/lib/session';
import type { BookingAttempt } from '@/lib/booking-attempt';
import { placeBooking, useSlotAvailability } from '@/lib/booking';
import { track } from '@/lib/pixel';
import ShopMap from '@/components/shop/ShopMap';
import { directionsUrl } from '@/lib/maps';
import { approximate } from '@/lib/location';
import { scrollMotion } from '@/lib/prefs';

type Svc = { key: string; name: string; duration_min: number; price: number; category?: string | null };
export type PublicShop = {
  id: string; slug: string; shop_code?: number; name: string; area: string; lat: number; lng: number; hours: string; offer: string | null;
  photos: string[]; rating_avg: number; rating_count: number; is_open: boolean; bookable: boolean; bookings_paused_until?: string | null;
  services: Svc[]; chairs: { id: string; barber: string; status: string; label?: string | null; off_reason?: string | null }[]; queue_len: number; free_chairs: number;
  preview?: boolean;   // the owner looking at a shop customers can't see yet
  google_place_id: string | null; mode?: 'simple' | 'system'; home_service?: boolean; loyalty10?: boolean; badge?: boolean;
  featured?: boolean; opens_at?: string | null;   // opens_at: when a closed shop opens next
  pay?: { vodafone: boolean; instapay: boolean; card: boolean } | null;
};
type Google = {
  google: string; address?: string | null; rating?: number | null; ratingCount?: number; mapsUrl?: string | null;
  openNow?: boolean | null; week?: string[]; photos?: { name: string; author: string; authorUri: string | null }[];
};
type Look = { style: string; note: string };
type BookingDraft = {
  people: number; members: string[][]; when?: 'now' | 'later'; at?: string | null;
  pref?: string | null; prefs?: (string | null)[]; day?: string; looks?: Look[]; step?: number;
};
const SHOP_PHOTOS = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/shop-photos/`;
const KEEP = (slug: string) => `ehlaqly:pick:${slug}`;
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** 0 = Sunday, in Cairo time (same as the database's days off). */
const cairoDow = (d: Date) => WEEKDAYS.indexOf(d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Africa/Cairo' }));

/**
 * A real shop's page: everything about the shop first (photos, place, hours, chairs, prices, payment),
 * then booking — now, or on a chosen day and time. The barber confirms the request.
 */
export default function LiveShop({ slug, initial, initialWeek }: { slug: string; initial?: PublicShop; initialWeek?: DayHours[] }) {
  const { t, prefs } = usePrefs();
  // null on the first paint: the server renders the shop before this device's saved state loads
  const session = useOptionalSession();
  const here = session?.location ?? null;
  const locationSet = session?.locationSet ?? false;
  const router = useRouter();
  const bookRef = useRef<HTMLDivElement | null>(null);
  const [bookInView, setBookInView] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [shop, setShop] = useState<PublicShop | null | undefined>(initial);   // initial: shop_public read on the server
  const [g, setG] = useState<Google | null>(null);
  const [week, setWeek] = useState<DayHours[]>(initialWeek ?? []);   // initialWeek: shop_hours_get read on the server
  const [photo, setPhoto] = useState(0);
  const swipeX = useRef<number | null>(null);
  const [people, setPeople] = useState(1);
  const [members, setMembers] = useState<string[][]>([[]]);
  const [looks, setLooks] = useState<Look[]>([{ style: '', note: '' }]);
  const [draftReady, setDraftReady] = useState(false);
  const [loyalty, setLoyalty] = useState<({ stamps: number; free_next: boolean } & LoyaltyRule) | null>(null);
  const loyaltyText = useLoyaltyText();
  const [active, setActive] = useState(0);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [step, setStep] = useState<BookStep>(1);   // decision 65: services → time → confirm
  // the sticky «احجز دورك دلوقتي» hides once the booking steps are on screen (decision 83)
  useEffect(() => {
    const el = bookRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setBookInView(e.isIntersecting), { rootMargin: '0px 0px -30% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [shop, step]);
  const [day, setDay] = useState(0);
  const [slotRetry, setSlotRetry] = useState(0);
  const [at, setAt] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [signIn, setSignIn] = useState(false);   // decision 79: «عندك حساب؟» opens a sheet over the shop
  const [codeFor, setCodeFor] = useState<string | null>(null);   // a guest's first booking: WhatsApp code to this number
  const [needPhone, setNeedPhone] = useState(false);
  const [agree, setAgree] = useState(false);   // a new account on this device needs the terms first (R9.8)
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const attempt = useRef<BookingAttempt | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [barbers, setBarbers] = useState<Barber[]>([]);
  const [barberChoices, setBarberChoices] = useState<(string | null)[]>([null]);
  // R13.5 bundles (several services at one price) and add-ons the shop shows; add-ons are paid at the shop
  const [extras, setExtras] = useState<{ bundles: { id: string; name: string; services: string[]; price: number; regular: number }[];
    options: { id: string; key: string; name: string; price: number }[] }>({ bundles: [], options: [] });
  const [workerPrices, setWorkerPrices] = useState<Record<string, number>>({});   // R13.5 `${chair}:${service}` → that barber's own price
  const [own, setOwn] = useState<Record<string, string>>({});   // service key → the one barber who does it   // chosen barber (chair id), null = whoever is free

  // Calendar days in Cairo, including the last day in the shop's booking window.
  const [ahead, setAhead] = useState(14);
  // R11.8: are «now» bookings taken right now (closed by hand / with the hours, or the wait is over the shop's limit)
  const [qs, setQs] = useState<{ now_open: boolean; reason: 'closed' | 'busy' | null; wait_min: number; limit: number | null } | null>(null);
  const shopId = shop?.id;
  // every minute while the page is visible, and on coming back to it; the first load fetches it with the shop
  const qsFirst = useRef(true);
  usePoll(() => {
    if (qsFirst.current) { qsFirst.current = false; return; }
    return call<typeof qs>('shop_queue_state', { p_shop: shopId }).then((q) => { setQs(q); if (q && !q.now_open) setWhen('later'); });
  }, 60000, !!shopId);
  const today = dayKey(new Date());
  const days = useMemo(() => Array.from({ length: ahead + 1 }, (_, i) => new Date(Date.parse(today) + i * 86400000)), [ahead, today]);
  const selectedDay = days[day];

  useEffect(() => {
    (initial ? Promise.resolve(initial) : call<PublicShop | null>('shop_public', { p_slug: slug })).then((s) => {
      if (s !== initial) setShop(s);
      if (s) { try { rememberRef(localStorage, s.id, window.location.search); } catch { /* ignore */ } }   // came from the barber's QR / link
      // B-02: one shop_page_boot request gives every part below; a part it lacks (old server, failed part) is read on its own
      const boot = s ? callOr<Record<string, unknown> | null>('shop_page_boot', { p_shop: s.id }, async () => null).catch(() => null) : null;
      const read = <T,>(key: string, fn: RpcName): Promise<T> => boot!.then((b) => (b && key in b ? (b[key] as T) : (call(fn, { p_shop: s!.id }) as Promise<T>)));
      if (s) read<({ stamps: number; free_next: boolean } & LoyaltyRule) | null>('loyalty', 'shop_loyalty').then(setLoyalty).catch(() => {});
      if (s) read<{ ahead_days: number } | null>('book_window', 'shop_book_window').catch(() => null).then((w) => {
        const window = Math.min(Math.max(w?.ahead_days ?? 14, 1), 60);
        setAhead(window);
        setDay((current) => Math.min(current, window));
      });
      if (s && !s.is_open) setWhen('later');
      if (s) read<typeof qs>('queue', 'shop_queue_state').then((q) => { setQs(q); if (q && !q.now_open) setWhen('later'); }).catch(() => {});
      if (s) read<DayHours[]>('hours', 'shop_hours_get').then(setWeek).catch(() => {});
      if (s) read<Barber[]>('barbers', 'shop_barbers').then(setBarbers).catch(() => {});
      // a reply of another shape (an older server, a cache) must never break the shop page
      if (s) read<Partial<typeof extras> | null>('extras', 'shop_extras')
        .then((x) => setExtras({ bundles: Array.isArray(x?.bundles) ? x.bundles : [], options: Array.isArray(x?.options) ? x.options : [] })).catch(() => {});
      if (s) read<{ chair_id: string; key: string; price: number }[]>('worker_prices', 'shop_worker_prices')
        .then((l) => setWorkerPrices(Object.fromEntries((Array.isArray(l) ? l : []).map((w) => [`${w.chair_id}:${w.key}`, w.price])))).catch(() => {});
      if (s) read<{ key: string; chair_id: string | null }[]>('custom_services', 'shop_custom_services')
        .then((l) => setOwn(Object.fromEntries(l.filter((c) => c.chair_id).map((c) => [c.key, c.chair_id!])))).catch(() => {});
      if (s?.google_place_id) fetch(`/api/place?id=${encodeURIComponent(s.google_place_id)}`).then((r) => r.json()).then(setG).catch(() => {});
    }).catch(() => setShop(null));
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEEP(slug)) || 'null') as BookingDraft | null;
      if (kept) {
        setPeople(kept.people); setMembers(kept.members);
        if (kept.when) setWhen(kept.when);
        if (kept.at) setAt(kept.at);
        setBarberChoices(kept.prefs ?? [kept.pref ?? null]);
        if (kept.looks) setLooks(kept.looks);
        setStep(cleanStep(kept.step));
        const savedDay = kept.day ?? (kept.at ? dayKey(new Date(kept.at)) : '');
        const offset = (Date.parse(savedDay) - Date.parse(dayKey(new Date()))) / 86400000;
        if (Number.isInteger(offset)) setDay(Math.max(0, Math.min(offset, 60)));
      }
      const asked = new URLSearchParams(location.search).get('barber');
      if (asked && /^[0-9a-f-]{36}$/.test(asked)) setBarberChoices((cur) => [asked, ...cur.slice(1)]);
    } catch { /* nothing kept */ }
    setDraftReady(true);
    hasSession().then(async (yes) => {
      setSignedIn(yes);
      if (!yes) return;
      const p = await myProfile();
      if (p) { setName(p.full_name ?? ''); setPhone(p.phone ?? ''); setNeedPhone(!p.phone); }
    }).catch(() => {});
  }, [slug]);

  useEffect(() => {
    if (!draftReady || !selectedDay) return;
    try { sessionStorage.setItem(KEEP(slug), JSON.stringify({ people, members, when, at, prefs: barberChoices, day: dayKey(selectedDay), looks, step })); } catch { /* ignore */ }
  }, [slug, people, members, when, at, barberChoices, selectedDay, looks, step, draftReady]);

  const bySvc = useMemo(() => new Map((shop?.services ?? []).map((s) => [s.key, s])), [shop]);
  // R13.5: priced services grouped by the shop's categories (in first-seen order), uncategorised last
  const svcGroups = useMemo(() => {
    const priced = (shop?.services ?? []).filter((sv) => sv.price > 0);
    const names = [...new Set(priced.map((sv) => sv.category ?? null))].sort((a, b) => (a === null ? 1 : b === null ? -1 : 0));
    return names.map((name) => ({ name, items: priced.filter((sv) => (sv.category ?? null) === name) }));
  }, [shop]);
  // the longest person's services: the appointment holds the chair that long (+5 minutes, in the database)
  const durations = members.slice(0, people).map((services) =>
    services.reduce((sum, key) => sum + (bySvc.get(key)?.duration_min ?? 0), 0) || 30);
  const minutes = durations.length ? Math.max(...durations) : 30;

  useEffect(() => {
    if (!shop) return;
    // «احجز تاني»: the same people and services as the old booking, at today's prices (from shop_public)
    let again: string[][] | null = null;
    try { again = parseAgain(new URLSearchParams(location.search).get('again'), shop.services.map((s) => s.key)); } catch { /* no URL */ }
    if (again) {
      const n = again.length;
      setPeople(n); setMembers(again);
      setLooks((cur) => Array.from({ length: n }, (_, i) => cur[i] ?? { style: '', note: '' }));
      return;
    }
  }, [shop]);
  const orders = members.slice(0, people);
  // the visit's length: people are served side by side when chairs are free, so the longest person sets it
  const visitMin = minutes;
  const endsAt = when === 'later' && at && visitMin ? new Date(new Date(at).getTime() + visitMin * 60000).toISOString() : null;
  const visitDow = cairoDow(when === 'later' ? (at ? new Date(at) : days[day]) : new Date());
  const fits = (barber: Barber, services: string[]) => !barber.days_off.includes(visitDow)
    && services.every((key) => barber.services.some((service) => service.key === key));
  const choices = orders.map((services, index) => {
    const linked = [...new Set(services.map((key) => own[key]).filter(Boolean))];
    // a barber from a link (?barber=) who left the shop is dropped: the booking goes to any barber
    const picked = barberChoices[index] ?? null;
    const chairId = linked[0] ?? (picked && barbers.some((barber) => barber.chair_id === picked) ? picked : null);
    return { linked, chairId, barber: barbers.find((barber) => barber.chair_id === chairId) };
  });
  // each person's price with their chosen barber (the barber's own price when set, else the shop's; book() prices the same way)
  // exactly a bundle's services → the bundle price (book() does the same)
  const bundleFor = (services: string[]) => {
    const want = [...new Set(services)].sort().join(',');
    return services.length > 1 ? extras.bundles.filter((b) => [...new Set(b.services)].sort().join(',') === want).sort((a, b) => a.price - b.price)[0] : undefined;
  };
  const prices = orders.map((services, index) => bundleFor(services)?.price ?? services.reduce((sum, key) => {
    const chair = choices[index].chairId;
    return sum + ((chair ? workerPrices[`${chair}:${key}`] : undefined) ?? bySvc.get(key)?.price ?? 0);
  }, 0));
  const total = prices.reduce((sum, price) => sum + price, 0);
  const slotKey = shopId && selectedDay && when === 'later' ? JSON.stringify({
    p_shop: shopId, p_day: dayKey(selectedDay), p_minutes: durations,
    p_workers: choices.map(({ chairId }) => chairId),
  }) : null;
  const currentSlots = useSlotAvailability(slotKey, slotRetry);
  const slots = currentSlots?.slots;
  const nextSlot = currentSlots?.next;
  const chosenSlotAvailable = !!slots?.some((slot) => slot.at === at && slot.state === 'available');
  // a kept confirm step whose hour was taken meanwhile goes back to picking the time
  useEffect(() => { if (step === 3 && when === 'later' && slots && !chosenSlotAvailable) setStep(2); }, [step, when, slots, chosenSlotAvailable]);
  useEffect(() => {
    if (at && slots && !chosenSlotAvailable) setAt(null);
  }, [at, slots, chosenSlotAvailable]);
  const tied = choices[active]?.linked[0];
  const chosen = choices[active]?.barber;
  const chooseBarber = (chairId: string | null) =>
    setBarberChoices((current) => Array.from({ length: people }, (_, index) => index === active ? chairId : current[index] ?? null));

  if (shop === undefined) return <div className="c-pad"><div className="empty">{t('بنفتح المحل...')}</div></div>;
  if (shop === null) {
    return <div className="c-pad"><div className="empty">{t('المحل ده مش متاح على احلقلي دلوقتي.')}<Link className="btn sm" href="/explore">{t('شوف الحلاقين القريبين')}</Link></div></div>;
  }

  const resize = (n: number) => {
    const next = Math.max(1, Math.min(MAX_PEOPLE, n));
    setPeople(next);
    setBarberChoices((cur) => cur.slice(0, next));
    setMembers((cur) => Array.from({ length: next }, (_, i) => cur[i] ?? []));
    setLooks((cur) => Array.from({ length: next }, (_, i) => cur[i] ?? { style: '', note: '' }));
    setActive((a) => Math.min(a, next - 1));
  };
  const toggle = (k: string) => setMembers((cur) => cur.map((m, i) => {
    if (i !== active) return m;
    if (m.includes(k)) return m.filter((x) => x !== k);
    if (k === 'both') return [...m.filter((x) => x !== 'hair' && x !== 'beard'), k];
    if (k === 'hair' || k === 'beard') return [...m.filter((x) => x !== 'both'), k];
    return [...m, k];
  }));

  // decision 65: move between the 3 steps (confirm only with «now» or a free hour), back to the top of the steps
  const goStep = (n: BookStep) => {
    if (!canReach(n, { when, slotOk: !!chosenSlotAvailable })) return;
    setStep(n); setErr(null);
    requestAnimationFrame(() => document.getElementById('book')?.scrollIntoView({ behavior: scrollMotion(), block: 'start' }));
  };
  const send = async () => {
    if (submitting.current) return;
    setErr(null);
    if (when === 'later' && !chosenSlotAvailable) return setErr(t('اختار الساعة.'));
    const invalid = choices.findIndex(({ linked, chairId, barber }, index) =>
      linked.length > 1 || (chairId !== null && (!barber || !fits(barber, orders[index]))));
    if (invalid !== -1) {
      setActive(invalid);
      return setErr(t('راجع اختيار الخدمات والحلاق للفرد {number}.', { number: (invalid + 1).toLocaleString(uiLocale()) }));
    }
    if (!signedIn || needPhone) {
      if (name.trim().length < 2) return setErr(t('اكتب اسمك.'));
      if (!PHONE_RE.test(phone)) return setErr(t('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.'));
      if (!signedIn && !agree) return setErr(t('لازم توافق على الشروط وسياسة الخصوصية الأول.'));
    }
    submitting.current = true;
    setBusy(true);
    try {
      if (!signedIn || needPhone) { await guestSignIn(name, phone); setSignedIn(true); setNeedPhone(false); }
      const id = await placeBooking(`ehlaqly:booking-attempt:${slug}`, attempt, {
        p_shop: shop.id, p_members: orders.map((services, index) => ({ services, chair_id: choices[index].chairId })),
        p_mode: 'walk', p_travel_min: 10,
        p_at: when === 'later' ? at : null,
      }, looks.slice(0, people));
      track('Schedule', id, { people, when: when === 'later' ? 'later' : 'now' });
      try { sessionStorage.removeItem(KEEP(slug)); localStorage.setItem('ehlaqly:request', id); } catch { /* ignore */ }
      router.push(`/r/${id}`);
    } catch (e) {
      const code = errorCode(e);
      if (code === 'phone_unverified') {   // a guest's first booking on this device: the code, then the same booking
        const p = phone || (await myProfile().catch(() => null))?.phone || '';
        if (p) { setCodeFor(p); return; }
      }
      setErr((e as Error).message);
      if (code === 'booking_active') {
        try { const last = localStorage.getItem('ehlaqly:request'); if (last) router.push(`/r/${last}`); } catch { /* ignore */ }
      }
      if (code === 'slot_full' || code === 'shop_break') setAt(null);
      if (when === 'later') setSlotRetry((revision) => revision + 1);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const mapsUrl = directionsUrl(shop.lat, shop.lng) ?? g?.mapsUrl ?? '#';   // directions as a link only (Location 2.0)
  const gallery = [...shop.photos.map((src) => ({ src, credit: null as null | { author: string; authorUri: string | null } })),
    ...(g?.photos ?? []).map((p) => ({ src: `/api/places/photo?name=${encodeURIComponent(p.name)}`, credit: { author: p.author, authorUri: p.authorUri } }))];
  const open = shop.is_open;
  const opens = !open ? opensLabel(shop.opens_at, new Date(), prefs.lang === 'en' ? 'en' : 'ar') : null;
  const shown = gallery[Math.min(photo, gallery.length - 1)];
  const away = locationSet && here ? kmBetween(here, shop) : null;   // no customer location, no distance
  const todayHours = week.find((w) => w.dow === cairoDow(new Date()));
  const closesAt = open && todayHours && !todayHours.closed && todayHours.closes
    ? (prefs.lang === 'ar' ? hourWords(todayHours.closes) : todayHours.closes.slice(0, 5)) : null;
  const canBook = shop.bookable && !shop.bookings_paused_until;
  const share = async () => {
    const url = `${location.origin}/s/${shop.slug}`;
    try {
      if (navigator.share) await navigator.share({ title: shop.name, url });
      else { await navigator.clipboard?.writeText(url); setShareMsg(t('الرابط اتنسخ.')); setTimeout(() => setShareMsg(null), 2500); }
    } catch { /* the customer closed the share sheet */ }
  };
  const nextPhoto = () => {
    document.getElementById('shop-photos')?.scrollIntoView({ behavior: scrollMotion(), block: 'start' });
    if (gallery.length > 1) setPhoto((i) => (i + 1) % gallery.length);
  };

  const previewing = !!shop.preview || (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('preview') === '1');
  return (
    <div className="c-pad customer-shop">
      {previewing && (
        <p className="note warn" role="status"><Icon name="eye" size={18} />
          <span className="flex-1">{t('دي معاينة: الزبون بيشوف محلك كده.')}{shop.preview ? t(' المحل لسه مش ظاهر للزباين.') : ''} {t('الحجز مقفول هنا.')}</span>
          <Link href="/barber" className="btn sm ghost">{t('رجوع للمحل')}</Link></p>
      )}
      <Link href="/explore" className="back"><Icon name="arrowBack" size={20} />{t('رجوع')}</Link>

      <div className="shop-gallery" id="shop-photos">
        <div className="gallery-tools">
          <button type="button" className="icon-btn" onClick={() => void share()} aria-label={t('شارك المحل')}><Icon name="share" size={20} /></button>
          <FavButton shopId={shop.id} label={false} />
        </div>
        {shown ? (
          <>
            {/* the shop's own photos come resized for the screen; any other source (Google) is shown as it is */}
            <Image src={shown.src} alt={t('صورة {name}', { name: shop.name })} width={1280} height={720} sizes="(max-width: 640px) 100vw, 640px"
              unoptimized={!shown.src.startsWith(SHOP_PHOTOS)} loading="eager" fetchPriority="high"
              onTouchStart={(e) => { swipeX.current = e.touches[0].clientX; }}
              onTouchEnd={(e) => {
                const start = swipeX.current; swipeX.current = null;
                if (start == null || gallery.length < 2) return;
                const dx = e.changedTouches[0].clientX - start;
                if (Math.abs(dx) < 40) return;
                // the next photo comes from the reading side: swipe right in Arabic, left in English
                const step = (dx > 0) === (document.documentElement.dir === 'rtl') ? 1 : -1;
                setPhoto((i) => (i + step + gallery.length) % gallery.length);
              }} />
            {gallery.length > 1 && (
              <div className="gallery-dots" role="group" aria-label={t('صور المحل')}>
                {gallery.map((_, i) => <button key={i} type="button" className={i === photo ? 'on' : ''} aria-current={i === photo ? 'true' : undefined} onClick={() => setPhoto(i)} aria-label={t('صورة {v0}', { v0: i + 1 })} />)}
              </div>
            )}
            {shown.credit && <small className="gallery-credit">Google Maps{shown.credit.author ? ` · ${shown.credit.author}` : ''}</small>}
          </>
        ) : (
          <div className="gallery-empty"><Icon name="store" size={44} /><span className="muted small">{t('لسه المحل ما رفعش صور')}</span></div>
        )}
      </div>

      <div className="grid gap-1.5">
        <h1 className="title big">{t(shop.name)}{shop.badge && <span className="badge-ok" title={t('فريق احلقلي اتأكد من المحل')}><Icon name="shield" size={16} />{t('موثّق')}</span>}</h1>
        {shop.featured && <span className="featured-mark"><Icon name="star" size={14} />{t('مميّز من احلقلي')}</span>}
        <span className="row small flex-wrap">
          {shop.shop_code != null && <span className="muted">{t('كود المحل {code}', { code: fmtCode(shop.shop_code, prefs.lang) })}</span>}
          {away != null && <span className="row gap-1"><Icon name="pin" size={16} />{approximate(here?.source) ? t('حوالي') + ' ' : ''}{fmtDist(away)}</span>}
          <span className="rate"><Icon name="star" size={16} />{shop.rating_count ? Number(shop.rating_avg).toFixed(1) : t('محل جديد على احلقلي')}</span>
          <span className="muted">{shop.rating_count ? t('({rating_count} تقييم على احلقلي)', { rating_count: shop.rating_count }) : ''}{g?.rating ? t(' · {v0} على Google ({ratingCount})', { v0: g.rating.toFixed(1), ratingCount: g.ratingCount }) : ''}</span>
        </span>
        <span className={`status ${open ? 'ok' : 'off'}`}><i aria-hidden="true" />{closesAt ? t('مفتوح لحد {v0}', { v0: closesAt }) : t(open ? 'فاتح دلوقتي' : 'مقفول دلوقتي')}{opens ? ` · ${opens}` : ''}</span>
        {shareMsg && <span className="small ok" role="status">{shareMsg}</span>}
        {shop.offer && <span className="offer"><Icon name="gift" size={17} />{shop.offer}</span>}
      </div>
      <div className="shop-quick">
        <a href={mapsUrl} target="_blank" rel="noreferrer"><Icon name="pin" size={22} />{t('اللوكيشن')}</a>
        <a href="#shop-hours"><Icon name="clock" size={22} />{t('المواعيد')}</a>
        <button type="button" onClick={nextPhoto} disabled={!gallery.length}><Icon name="image" size={22} />{t('الصور')}{gallery.length ? <> <bdi dir="ltr">({gallery.length})</bdi></> : null}</button>
      </div>

      <ShopPrices services={shop.services} />

      <ShopFacts shop={shop} address={g?.address} week={week} googleWeek={g?.week} loyaltyLine={loyaltyText(loyalty ?? {})} />

      <ShopBarbers shop={shop} barbers={barbers} />

      {signedIn && loyalty && <Stamps stamps={loyalty.stamps} freeNext={loyalty.free_next} rule={loyalty} />}

      <LiveReviews shopId={shop.id} avg={Number(shop.rating_avg)} count={shop.rating_count} />

      <section className="shop-map">
        <ShopMap label={t('مكان {name} على الخريطة', { name: shop.name })} height={220}
          points={[{ id: shop.id, lat: shop.lat, lng: shop.lng, kind: 'ehlaqly' }]} />
      </section>

      {!shop.bookable || previewing ? (
        <p className="note warn"><span>{t('المحل ده مش بياخد حجوزات من احلقلي دلوقتي.')}</span></p>
      ) : shop.bookings_paused_until ? (
        <p className="note warn" role="status"><Icon name="clock" size={18} /><span>{shop.bookings_paused_until === 'infinity'
          ? t('المحل موقف الحجز من احلقلي شوية. تقدر تروح المحل على طول.')
          : t('المحل موقف الحجز من احلقلي لحد {v0}. تقدر تروح المحل على طول.', { v0: new Date(shop.bookings_paused_until).toLocaleTimeString(prefs.lang === 'en' ? 'en-GB' : 'ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) })}</span></p>
      ) : (
        <div id="book" ref={bookRef} className="grid gap-3">
          <BookingSteps
            step={step} goStep={goStep} when={when} setWhen={setWhen} chosenSlotAvailable={chosenSlotAvailable}
            people={people} resize={resize} active={active} setActive={setActive}
            orders={orders} setMembers={setMembers} looks={looks} setLooks={setLooks}
            extras={extras} bySvc={bySvc} bundleFor={bundleFor} svcGroups={svcGroups} toggle={toggle}
            barbers={barbers} chosen={chosen} tied={tied} fits={fits} visitDow={visitDow} chooseBarber={chooseBarber}
            qs={qs} shop={shop} opens={opens} days={days} day={day} setDay={setDay}
            at={at} setAt={setAt} currentSlots={currentSlots} slots={slots} nextSlot={nextSlot}
            setSlotRetry={setSlotRetry} minutes={minutes} selectedDay={selectedDay}
            choices={choices} prices={prices} visitMin={visitMin} endsAt={endsAt} total={total}
            signedIn={signedIn} setSignedIn={setSignedIn} needPhone={needPhone} setNeedPhone={setNeedPhone}
            name={name} setName={setName} phone={phone} setPhone={setPhone}
            agree={agree} setAgree={setAgree} setSignIn={setSignIn} signIn={signIn}
            codeFor={codeFor} setCodeFor={setCodeFor} err={err} setErr={setErr} busy={busy} send={send}
          />
        </div>
      )}
      {canBook && !previewing && !bookInView && (
        <div className="book-sticky">
          <a href="#book" className="btn xl"><Icon name="ticket" size={20} />{t('احجز دورك دلوقتي')}</a>
        </div>
      )}
    </div>
  );
}
