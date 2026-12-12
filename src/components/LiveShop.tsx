'use client';
import { uiLocale } from '@/lib/i18n';
import Link from 'next/link';
import { usePrefs } from '@/lib/prefs-context';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePoll } from '@/lib/poll';
import { BOOK_STEPS, canReach, cleanStep, type BookStep } from '@/lib/booking-steps';
import { useRouter } from 'next/navigation';
import { call, guestSignIn, hasSession, myProfile, sb } from '@/lib/sb';
import SignInSheet from '@/components/SignInSheet';
import GuestCodeSheet from '@/components/GuestCodeSheet';
import { errorCode } from '@/lib/errors';
import { MAX_PEOPLE, SERVICE_ICON, STYLES, styleName } from '@/lib/catalog';
import { PHONE_RE, onlyDigits } from '@/lib/format';
import Icon from '@/components/Icon';
import TermsCheck from '@/components/TermsCheck';
import LiveReviews from '@/components/LiveReviews';
import { Stamps, useLoyaltyText, type LoyaltyRule } from '@/components/LoyaltyCard';
import { hourWords, hoursSummary, type DayHours } from '@/components/barber/HoursEditor';
import { BarberAvatar, BarberCard, FavButton, type Barber } from '@/components/Favorites';
import { rememberRef } from '@/lib/referral';
import { parseAgain } from '@/lib/rebook';
import { kmBetween, opensLabel } from '@/lib/shop-filters';
import { fmtDist } from '@/lib/format';
import { useOptionalSession } from '@/lib/session';
import { bookingAttempt, clearBookingAttempt, type BookingAttempt } from '@/lib/booking-attempt';
import { track } from '@/lib/pixel';
import dynamic from 'next/dynamic';
import { directionsUrl } from '@/lib/maps';
import { approximate } from '@/lib/location';

const MapView = dynamic(() => import('@/components/MapView'), { ssr: false });

type Svc = { key: string; name: string; duration_min: number; price: number; category?: string | null };
export type PublicShop = {
  id: string; slug: string; name: string; area: string; lat: number; lng: number; hours: string; offer: string | null;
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
type Slot = { at: string; state: 'available' | 'full' | 'unavailable' };
type SlotAvailability = { slots: Slot[]; next: string | null };
type Look = { style: string; note: string };
type BookingDraft = {
  people: number; members: string[][]; when?: 'now' | 'later'; at?: string | null;
  pref?: string | null; prefs?: (string | null)[]; day?: string; looks?: Look[]; step?: number;
};
const KEEP = (slug: string) => `ehlaqly:pick:${slug}`;
const CHAIR_LABEL: Record<string, string> = { free: 'فاضي', busy: 'بيحلق', waiting: 'مستني زبون', off: 'استراحة' };
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const dayName = (d: Date, i: number) => (i === 0 ? 'النهارده' : i === 1 ? 'بكرة' : d.toLocaleDateString(uiLocale(), { weekday: 'long', timeZone: 'Africa/Cairo' }));
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** 0 = Sunday, in Cairo time (same as the database's days off). */
const cairoDow = (d: Date) => WEEKDAYS.indexOf(d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Africa/Cairo' }));
const hm = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/**
 * A real shop's page: everything about the shop first (photos, place, hours, chairs, prices, payment),
 * then booking — now, or on a chosen day and time. The barber confirms the request.
 */
export default function LiveShop({ slug, initial }: { slug: string; initial?: PublicShop }) {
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
  const [week, setWeek] = useState<DayHours[]>([]);
  const [photo, setPhoto] = useState(0);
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
  const [slotResult, setSlotResult] = useState<{ key: string; availability: SlotAvailability | null } | null>(null);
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
      if (s) call<({ stamps: number; free_next: boolean } & LoyaltyRule) | null>('shop_loyalty', { p_shop: s.id }).then(setLoyalty).catch(() => {});
      if (s) call<{ ahead_days: number } | null>('shop_book_window', { p_shop: s.id }).catch(() => null).then((w) => {
        const window = Math.min(Math.max(w?.ahead_days ?? 14, 1), 60);
        setAhead(window);
        setDay((current) => Math.min(current, window));
      });
      if (s && !s.is_open) setWhen('later');
      if (s) call<typeof qs>('shop_queue_state', { p_shop: s.id }).then((q) => { setQs(q); if (q && !q.now_open) setWhen('later'); }).catch(() => {});
      if (s) call<DayHours[]>('shop_hours_get', { p_shop: s.id }).then(setWeek).catch(() => {});
      if (s) call<Barber[]>('shop_barbers', { p_shop: s.id }).then(setBarbers).catch(() => {});
      // a reply of another shape (an older server, a cache) must never break the shop page
      if (s) call<Partial<typeof extras> | null>('shop_extras', { p_shop: s.id })
        .then((x) => setExtras({ bundles: Array.isArray(x?.bundles) ? x.bundles : [], options: Array.isArray(x?.options) ? x.options : [] })).catch(() => {});
      if (s) call<{ chair_id: string; key: string; price: number }[]>('shop_worker_prices', { p_shop: s.id })
        .then((l) => setWorkerPrices(Object.fromEntries((Array.isArray(l) ? l : []).map((w) => [`${w.chair_id}:${w.key}`, w.price])))).catch(() => {});
      if (s) call<{ key: string; chair_id: string | null }[]>('shop_custom_services', { p_shop: s.id })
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
  const currentSlots = slotResult?.key === slotKey ? slotResult?.availability : undefined;
  const slots = currentSlots?.slots;
  const nextSlot = currentSlots?.next;
  const chosenSlotAvailable = !!slots?.some((slot) => slot.at === at && slot.state === 'available');
  // a kept confirm step whose hour was taken meanwhile goes back to picking the time
  useEffect(() => { if (step === 3 && when === 'later' && slots && !chosenSlotAvailable) setStep(2); }, [step, when, slots, chosenSlotAvailable]);
  useEffect(() => {
    if (!slotKey) return;
    let current = true;
    let loading = false;
    const refresh = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const availability = await call<SlotAvailability>('shop_customer_slots', JSON.parse(slotKey));
        if (current) setSlotResult({ key: slotKey, availability });
      } catch {
        if (current) setSlotResult({ key: slotKey, availability: null });
      } finally {
        loading = false;
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 20000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [slotKey, slotRetry]);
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
    requestAnimationFrame(() => document.getElementById('book')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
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
      const args = {
        p_shop: shop.id, p_members: orders.map((services, index) => ({ services, chair_id: choices[index].chairId })),
        p_mode: 'walk', p_travel_min: 10,
        p_at: when === 'later' ? at : null,
      };
      const { data: { session } } = await sb().auth.getSession();
      const storageKey = `ehlaqly:booking-attempt:${slug}`;
      attempt.current = await bookingAttempt(storageKey, attempt.current, { ...args, account: session?.user.id });
      const r = await call<{ request_id: string }>('book', { ...args, p_request_id: attempt.current.key });
      track('Schedule', r.request_id, { people, when: when === 'later' ? 'later' : 'now' });
      const picked = looks.slice(0, people);
      if (picked.some((l) => l.style || l.note.trim())) await call('set_request_style', { p_request: r.request_id, p_items: picked }).catch(() => {});
      try { sessionStorage.removeItem(KEEP(slug)); localStorage.setItem('ehlaqly:request', r.request_id); } catch { /* ignore */ }
      attempt.current = null;
      clearBookingAttempt(storageKey);
      router.push(`/r/${r.request_id}`);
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
  const freeNow = shop.chairs.filter((c) => c.status === 'free').length;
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
    document.getElementById('shop-photos')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shown.src} alt={t('صورة {name}', { name: shop.name })} />
            {gallery.length > 1 && (
              <div className="gallery-dots" role="tablist" aria-label={t('صور المحل')}>
                {gallery.map((_, i) => <button key={i} className={i === photo ? 'on' : ''} onClick={() => setPhoto(i)} aria-label={t('صورة {v0}', { v0: i + 1 })} />)}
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
          {away != null && <span className="row gap-1"><Icon name="pin" size={16} />{approximate(here?.source) ? t('حوالي') + ' ' : ''}{fmtDist(away)}</span>}
          <span className="rate"><Icon name="star" size={16} />{shop.rating_count ? Number(shop.rating_avg).toFixed(1) : t('محل جديد على إحلقلي')}</span>
          <span className="muted">{shop.rating_count ? t('({rating_count} تقييم على احلقلي)', { rating_count: shop.rating_count }) : ''}{g?.rating ? t(' · {v0} على Google ({ratingCount})', { v0: g.rating.toFixed(1), ratingCount: g.ratingCount }) : ''}</span>
        </span>
        <span className={`status ${open ? 'ok' : 'off'}`}><i aria-hidden="true" />{closesAt ? t('مفتوح لحد {v0}', { v0: closesAt }) : t(open ? 'فاتح دلوقتي' : 'مقفول دلوقتي')}{opens ? ` · ${opens}` : ''}</span>
        {shareMsg && <span className="small ok" role="status">{shareMsg}</span>}
        {shop.offer && <span className="offer"><Icon name="gift" size={17} />{shop.offer}</span>}
      </div>
      <div className="shop-quick">
        <a href={mapsUrl} target="_blank" rel="noreferrer"><Icon name="pin" size={22} />{t('اللوكيشن')}</a>
        <a href="#shop-hours"><Icon name="clock" size={22} />{t('المواعيد')}</a>
        <button type="button" onClick={nextPhoto} disabled={!gallery.length}><Icon name="image" size={22} />{t('الصور')}{gallery.length ? ` (${gallery.length})` : ''}</button>
      </div>

      {shop.services.length > 0 && (
        <section className="grid gap-2" aria-labelledby="svc-prices">
          <h2 id="svc-prices" className="h3">{t('الخدمات والأسعار')}</h2>
          <div className="price-grid">
            {shop.services.map((sv) => (
              <div key={sv.key} className="price-tile">
                <Icon name={SERVICE_ICON[sv.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={20} />
                <b>{t(sv.name)}</b>
                <span className="num">{sv.price} {t('جنيه')}</span>
                <span className="muted small">{t('حوالي {min} دقيقة', { min: sv.duration_min })}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card info-grid">
        <div className="info-item"><Icon name="pin" size={20} /><span><b>{t('المكان')}</b><span className="muted small">{g?.address || shop.area || t('على الخريطة')}</span></span></div>
        <div className="info-item" id="shop-hours"><Icon name="clock" size={20} /><span><b>{t('المواعيد')}</b>{<span className="muted small">{hoursSummary(week, prefs.lang) || shop.hours || t('كلّم المحل')}</span>}</span></div>
        <div className="info-item"><Icon name="chair" size={20} /><span><b>{shop.chairs.length} {shop.chairs.length === 1 ? t('كرسي') : t('كراسي')}</b><span className="muted small">{shop.is_open ? (freeNow ? t('{freeNow} فاضي دلوقتي', { freeNow }) : t('{queue_len} في الدور', { queue_len: shop.queue_len })) : t('المحل مقفول')}</span></span></div>
        <div className="info-item"><Icon name="cash" size={20} /><span><b>{t('الدفع')}</b><span className="muted small">{['كاش', shop.pay?.vodafone && 'فودافون كاش', shop.pay?.instapay && 'إنستاباي', shop.pay?.card && 'فيزا'].filter(Boolean).map((x) => t(x as string)).join(' · ')}</span></span></div>
        {shop.loyalty10 && <div className="info-item"><Icon name="gift" size={20} /><span><b>{t('كارت الولاء')}</b><span className="muted small">{loyaltyText(loyalty ?? {})}</span></span></div>}
      </section>

      {g?.week && g.week.length > 0 && (
        <details className="card"><summary><b>{t('مواعيد الأسبوع')}</b> <span className="muted small">{t('(من Google)')}</span></summary>
          <ul className="week-hours">{g.week.map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}

      <section className="card grid gap-2">
        <b>{t('الحلاقين')}</b>
        {barbers.length
          ? barbers.map((b) => <BarberCard key={b.chair_id} b={b} open={shop.is_open} />)
          : shop.chairs.map((c) => (
            <div key={c.id} className="between small"><span><Icon name="user" size={16} /> {c.label ? <>{c.label} · </> : null}{c.barber}</span>
              <span className={`pill ${c.status === 'free' ? 'ok' : c.status === 'busy' ? 'busy' : c.status === 'waiting' ? 'warn' : 'off'}`}>
                {!shop.is_open ? '—' : c.status === 'off' && c.off_reason === 'out_of_service' ? t('عطلان') : t(CHAIR_LABEL[c.status])}</span></div>
          ))}
      </section>

      {signedIn && loyalty && <Stamps stamps={loyalty.stamps} freeNext={loyalty.free_next} rule={loyalty} />}

      <LiveReviews shopId={shop.id} avg={Number(shop.rating_avg)} count={shop.rating_count} />

      <section className="shop-map">
        <MapView label={t('مكان {name} على الخريطة', { name: shop.name })} height={220}
          points={[{ id: shop.id, lat: shop.lat, lng: shop.lng, kind: 'ehlaqly' }]} />
      </section>

      {!shop.bookable || previewing ? (
        <p className="note warn"><span>{t('المحل ده مش بياخد حجوزات من احلقلي دلوقتي.')}</span></p>
      ) : shop.bookings_paused_until ? (
        <p className="note warn" role="status"><Icon name="clock" size={18} /><span>{shop.bookings_paused_until === 'infinity'
          ? t('المحل موقف الحجز من احلقلي شوية. تقدر تروح المحل على طول.')
          : t('المحل موقف الحجز من احلقلي لحد {v0}. تقدر تروح المحل على طول.', { v0: new Date(shop.bookings_paused_until).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) })}</span></p>
      ) : (
        <div id="book" ref={bookRef} className="grid gap-3">
          <ol className="book-steps" aria-label={t('خطوات الحجز')}>
            {BOOK_STEPS.map((x) => {
              const open = canReach(x.n, { when, slotOk: !!chosenSlotAvailable });
              return (
                <li key={x.n}>
                  <button type="button" className={`book-step${step === x.n ? ' on' : ''}${step > x.n ? ' done' : ''}`} disabled={!open}
                    aria-current={step === x.n ? 'step' : undefined} onClick={() => goStep(x.n)}>
                    <span className="num">{step > x.n ? '✓' : x.n}</span>{t(x.label)}
                  </button>
                </li>
              );
            })}
          </ol>
          {step === 1 && (<>
          <section className="card booking-options grid gap-3">
          <details className="opt-fold" open={people > 1 || undefined}>
          <summary><span className="step-title">{t('كام فرد؟')} <span className="muted small">{t('(اختياري)')}</span></span>
            <span className="muted small">{people === 1 ? t('فرد واحد') : people === 2 ? t('فردين') : t('{people} أفراد', { people })}</span></summary>
          <div className="people-pick" role="group" aria-label={t('عدد الأفراد')}>
            <button className="step" onClick={() => resize(people - 1)} disabled={people <= 1} aria-label={t('أقل')}><Icon name="minus" size={26} /></button>
            <div className="people-mid">
              <span className="people-icons" aria-hidden="true">{Array.from({ length: people }, (_, i) => <Icon key={i} name="user" size={22} />)}</span>
              <b className="num">{people === 1 ? t('فرد واحد') : people === 2 ? t('فردين') : t('{people} أفراد', { people })}</b>
            </div>
            <button className="step" onClick={() => resize(people + 1)} disabled={people >= MAX_PEOPLE} aria-label={t('أكتر')}><Icon name="plus" size={26} /></button>
          </div>
          </details>
          {people > 1 && (
            <div className="person-tabs" role="tablist">
              {orders.map((_, i) => (
                <button key={i} role="tab" aria-selected={active === i} className={`person-tab${active === i ? ' on' : ''}`} onClick={() => setActive(i)}>
                  <Icon name="user" size={18} />{t('الفرد')} {i + 1}{orders[i].length ? ' ✓' : ''}
                </button>
              ))}
            </div>
          )}

          <h2 className="step-title">{people > 1 ? t('خدمات الفرد {v0}', { v0: active + 1 }) : t('اختار الخدمات')}</h2>
          {extras.bundles.length > 0 && (
            <div className="grid gap-2">
              <h3 className="small muted">{t('باقات بسعر أقل')}</h3>
              <div className="svc-grid customer-services">
                {extras.bundles.filter((b) => b.services.every((k) => bySvc.has(k))).map((b) => {
                  const on = bundleFor(orders[active] ?? [])?.id === b.id;
                  return (
                    <button key={b.id} className={`svc${on ? ' on' : ''}`} aria-pressed={on}
                      onClick={() => setMembers((cur) => cur.map((m, i) => (i === active ? (on ? [] : [...b.services]) : m)))}>
                      {on && <span className="svc-check" aria-hidden="true"><Icon name="check" size={14} /></span>}
                      <span className="svc-ico" aria-hidden="true"><Icon name="ticket" size={24} /></span>
                      <b>{b.name}</b>
                      <span className="small muted">{b.services.map((k) => t(bySvc.get(k)?.name ?? k)).join(' + ')}</span>
                      <span className="num">{b.price} {t('جنيه')}{b.regular > b.price ? <s className="muted"> {b.regular}</s> : null}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {svcGroups.map((g) => (
            <div key={g.name ?? '-'} className="grid gap-2">
              {svcGroups.length > 1 && <h3 className="small muted">{g.name ?? t('خدمات تانية')}</h3>}
              <div className="svc-grid customer-services">
                {g.items.map((sv) => {
                  const on = orders[active]?.includes(sv.key);
                  return (
                    <button key={sv.key} className={`svc${on ? ' on' : ''}`} onClick={() => toggle(sv.key)} aria-pressed={on}>
                      {on && <span className="svc-check" aria-hidden="true"><Icon name="check" size={14} /></span>}
                      <span className="svc-ico" aria-hidden="true"><Icon name={SERVICE_ICON[sv.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={24} /></span>
                      <b>{t(sv.name)}</b>
                      <span className="num">{sv.price} {t('جنيه')} · {t('حوالي {min} دقيقة', { min: sv.duration_min })}</span>
                      {extras.options.some((o) => o.key === sv.key) && (
                        <span className="small muted">{t('إضافات في المحل:')} {extras.options.filter((o) => o.key === sv.key).map((o) => `${o.name} +${o.price}`).join('، ')}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <button type="button" className="btn ghost sm" onClick={() => {
            setMembers((current) => current.map((services, index) => index === active ? [] : services));
            setLooks((current) => current.map((look, index) => index === active ? { style: '', note: '' } : look));
          }}>{t('تخطي اختيار الخدمة')}</button>
          {!orders[active]?.length && <span className="muted small">{t('الخدمة تتحدد في المحل')}</span>}

          {orders[active]?.some((k) => ['hair', 'both', 'kids', 'beard'].includes(k)) && (
            <details className="opt-fold style-pick" open={!!(looks[active]?.style || looks[active]?.note) || undefined}>
              <summary><b className="row"><Icon name="scissors" size={18} />{t('شكل القصة')}{people > 1 ? t(' للفرد {v0}', { v0: active + 1 }) : ''} <span className="muted small">{t('(اختياري)')}</span></b>
                {looks[active]?.style && <span className="pill app">{styleName(looks[active].style)}</span>}</summary>
              <div className="style-grid">
                {STYLES.filter((st) => (st.beard ? orders[active].some((k) => k === 'beard' || k === 'both') : orders[active].some((k) => k !== 'beard'))).map((st) => {
                  const on = looks[active]?.style === st.key;
                  return (
                    <button key={st.key} type="button" className={`style-chip${on ? ' on' : ''}`} aria-pressed={on}
                      onClick={() => setLooks((cur) => cur.map((l, i) => (i === active ? { ...l, style: on ? '' : st.key } : l)))}>
                      <b>{t(st.name)}</b><span>{st.en}</span>
                    </button>
                  );
                })}
              </div>
              <input className="input" maxLength={200} placeholder={t('ملاحظة للحلاق (مثلاً: خفيف من فوق، سيب الطول)')} aria-label={t('ملاحظة للحلاق (مثلاً: خفيف من فوق، سيب الطول)')} value={looks[active]?.note ?? ''}
                onChange={(e) => setLooks((cur) => cur.map((l, i) => (i === active ? { ...l, note: e.target.value } : l)))} />
            </details>
          )}

          {barbers.length > 1 && (
            <details className="opt-fold" open={!!chosen || undefined}>
              <summary><span className="step-title">{t('عايز حلاق معيّن؟')} <span className="muted small">{t('(اختياري)')}</span></span>
                <span className="muted small">{chosen ? chosen.barber : t('أي حلاق')}</span></summary>
              <div className="barber-pick" role="radiogroup" aria-label={t('الحلاق')}>
                <button type="button" role="radio" aria-checked={!chosen} disabled={!!tied} className={`barber-opt${!chosen ? ' on' : ''}`} onClick={() => chooseBarber(null)}>
                  <span className="barber-ava empty" style={{ width: 44, height: 44 }} aria-hidden="true"><Icon name="users" size={22} /></span><b>{t('أي حلاق')}</b><span className="muted small">{t('أسرع دور')}</span>
                </button>
                {barbers.map((b) => {
                  const ok = fits(b, orders[active] ?? []);
                  return (
                    <button type="button" key={b.chair_id} role="radio" aria-checked={chosen?.chair_id === b.chair_id} disabled={(!ok || (!!tied && tied !== b.chair_id)) && chosen?.chair_id !== b.chair_id}
                      className={`barber-opt${chosen?.chair_id === b.chair_id ? ' on' : ''}`} onClick={() => chooseBarber(b.chair_id)}>
                      <BarberAvatar b={b} size={44} /><b>{b.barber}</b>
                      <span className="muted small">{!ok ? (b.days_off.includes(visitDow) ? t('إجازة اليوم ده') : t('مش بيعمل الخدمة دي')) : b.skills[0] ?? t('متاح')}</span>
                    </button>
                  );
                })}
              </div>
              {tied && chosen ? <span className="muted small">{t('الخدمة دي بيعملها')} {chosen.barber}{t('، فالحجز معاه.')}</span>
                : chosen && <span className="muted small">{t('لو اخترت حلاق معيّن، ممكن تستنى أكتر لحد ما يفضى.')}</span>}
            </details>
          )}

          </section>
          <button type="button" className="btn xl" onClick={() => goStep(2)}>{t('التالي: الميعاد')}</button>
          </>)}
          {step === 2 && (<>
          <h2 className="step-title">{t('عايز تروح امتى؟')}</h2>
          <div className="seg two">
            <button type="button" className={`seg-btn${when === 'now' ? ' on' : ''}`} disabled={!(qs ? qs.now_open : shop.is_open)} onClick={() => setWhen('now')} aria-pressed={when === 'now'}>
              <Icon name="walk" size={24} />{t('أقرب دور')}<span className="muted small">{!shop.is_open ? opens ?? t('المحل مقفول')
                : qs?.reason === 'busy' ? t('زحمة: الانتظار أكتر من {limit} دقيقة', { limit: qs.limit ?? 0 }) : t('أول دور')}</span></button>
            <button type="button" className={`seg-btn${when === 'later' ? ' on' : ''}`} onClick={() => setWhen('later')} aria-pressed={when === 'later'}>
              <Icon name="clock" size={24} />{t('ميعاد محدد')}<span className="muted small">{t('اختار يوم وساعة')}</span></button>
          </div>
          {when === 'now' && qs && qs.now_open && (
            <div className="wait-card" role="status">
              <Icon name="clock" size={22} />
              <span className="grid"><b>{qs.wait_min > 0 ? t('أقرب دور متوقع: {min} دقيقة', { min: qs.wait_min }) : t('أقرب دور متوقع: دلوقتي')}</b>
                <span className="small">{t('تقديري، بيتغيّر حسب الدور في المحل.')}</span></span>
            </div>
          )}
          {when === 'later' && (
            <div className="grid gap-2">
              <div className="day-pick">{days.map((dd, i) => (
                <button type="button" key={i} className={`day-btn${day === i ? ' on' : ''}`} onClick={() => { setDay(i); setAt(null); }}>
                  <b>{dayName(dd, i)}</b><span className="num small">{dd.toLocaleDateString(uiLocale(), { day: 'numeric', month: 'numeric', timeZone: 'Africa/Cairo' })}</span>
                </button>
              ))}</div>
              {currentSlots === null ? <div className="row small" role="status">{t('تعذر تحميل المواعيد.')}
                <button type="button" className="btn ghost sm" onClick={() => setSlotRetry((revision) => revision + 1)}>{t('حاول تاني')}</button></div>
                : !slots ? <div className="muted small" role="status">{t('بنشوف المواعيد الفاضية...')}</div>
                : slots.length ? (
                  <div className="slot-grid">{slots.map((s) => {
                    const label = s.state === 'available' ? t('متاح') : s.state === 'full' ? t('محجوز بالكامل') : t('غير متاح');
                    return (
                      <button type="button" key={s.at} className={`slot ${s.state}${at === s.at ? ' on' : ''}`} disabled={s.state !== 'available'} onClick={() => setAt(s.at)} aria-pressed={at === s.at}>
                        <span className="num">{hm(s.at)}</span><small>{label}</small>
                      </button>
                    );
                  })}</div>
                ) : null}
              {slots && !slots.some((slot) => slot.state === 'available') && (
                <div className="grid gap-2">
                  <span className="muted small">{t('مفيش مواعيد فاضية اليوم ده. اختار يوم تاني.')}</span>
                  {nextSlot && <button type="button" className="btn ghost sm" onClick={() => {
                    const index = days.findIndex((date) => dayKey(date) === dayKey(new Date(nextSlot)));
                    if (index >= 0) { setDay(index); setAt(nextSlot); }
                  }}>{t('أقرب موعد متاح')} · {new Date(nextSlot).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' })}</button>}
                </div>
              )}
              <span className="muted small">{t('الميعاد بياخد')} {minutes || 30} {t('دقيقة للخدمة + 5 دقايق، وبعده بيبدأ الميعاد اللي بعده. مواعيد المحل:')} {shop.hours || t('كلّم المحل')}.</span>
            </div>
          )}
          <div className="actions two">
            <button type="button" className="btn ghost" onClick={() => goStep(1)}>{t('رجوع')}</button>
            <button type="button" className="btn" disabled={!canReach(3, { when, slotOk: !!chosenSlotAvailable })} onClick={() => goStep(3)}>
              {when === 'later' && !at ? t('اختار الساعة') : t('التالي: التأكيد')}</button>
          </div>
          </>)}
          {step === 3 && (<>
          <h2 className="step-title">{t('راجع الحجز')}</h2>
          <div className="summary">
            <div className="sum-row"><span>{t('الميعاد')}</span><b>{when === 'now' ? t('دلوقتي · أول دور') : at && selectedDay ? t('{v0} الساعة {v1}', { v0: dayName(selectedDay, day), v1: hm(at) }) : t('لسه ما اخترتش')}</b></div>
            {orders.map((m, i) => (
              <div key={i} className="picked-line">
                {people > 1 && <b>{t('الفرد')} {i + 1}</b>}
                {m.length ? m.map((k) => <span key={k}>{t(bySvc.get(k)?.name)}</span>) : <span className="muted">{t('الخدمة تتحدد في المحل')}</span>}
                {choices[i]?.barber && <span className="pill">{choices[i].barber?.barber}</span>}
                {looks[i]?.style && <span className="pill app">{styleName(looks[i].style)}</span>}
                <b className="num">{m.length ? `${prices[i]} ${t('جنيه')}` : t('السعر يتحدد في المحل')}</b>
              </div>
            ))}
            <div className="sum-row"><span>{t('المدة')}</span><b className="num">{visitMin
              ? (endsAt && at ? t('{min} دقيقة · من {from} لحد {to}', { min: visitMin, from: hm(at), to: hm(endsAt) }) : t('حوالي {min} دقيقة', { min: visitMin }))
              : t('بتتحدد مع الحلاق')}</b></div>
            <div className="sum-row"><span>{t('الإجمالي')}</span><b className="num">{orders.every((m) => m.length > 0) ? `${total} ${t('جنيه')}` : total ? `${total} ${t('جنيه')} + ${t('السعر يتحدد في المحل')}` : t('السعر يتحدد في المحل')}</b></div>
            {(!signedIn || needPhone) && (
              <div className="grid gap-2">
                <span className="small">{t('من غير كلمة سر. المحل بيكلمك على الرقم ده.')}</span>
                <div className="field"><label htmlFor="bk-name">{t('اسمك')}</label><input id="bk-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" /></div>
                <div className="field"><label htmlFor="bk-phone">{t('رقم موبايلك')}</label><input id="bk-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(onlyDigits(e.target.value, 11))} autoComplete="tel" /></div>
                {!signedIn && <TermsCheck id="bk-terms" checked={agree} onChange={setAgree} />}
                {!signedIn && <button type="button" className="link-btn small" style={{ justifySelf: 'start' }} onClick={() => setSignIn(true)}>{t('عندك حساب؟ ادخل')}</button>}
              </div>
            )}
            {codeFor && <GuestCodeSheet phone={codeFor} onClose={() => setCodeFor(null)}
              onDone={() => { setCodeFor(null); void send(); }}
              onHasAccount={(message) => { setCodeFor(null); setErr(message); setSignIn(true); }} />}
            {signIn && <SignInSheet onClose={() => setSignIn(false)} onIn={() => {
              setSignIn(false); setSignedIn(true);
              void myProfile().then((p) => { if (p) { setName(p.full_name ?? ''); setPhone(p.phone ?? ''); setNeedPhone(!p.phone); } }).catch(() => {});
            }} />}
            <p className="note"><Icon name="bell" size={18} /><span>{when === 'later'
              ? t('الطلب بيروح للحلاق يأكد الميعاد. رقم دورك بيظهر قبل ميعادك بربع ساعة.')
              : shop.mode === 'simple'
                ? t('الطلب بيروح للحلاق على موبايله. لما يقبل هيظهرلك رقمك، والمحل هيكلمك على رقمك.')
                : t('الطلب بيروح للحلاق يأكده. رقم الدور ووقتك بيظهروا بعد ما يقبل.')}</span></p>
            {err && <p className="err" role="alert">{t(err)}</p>}
            <button className="btn xl" onClick={send} disabled={busy || (when === 'later' && !chosenSlotAvailable)}>
              {busy ? t('بنبعت الطلب...') : when === 'later' && !at ? t('اختار الساعة') : t('تأكيد الحجز')}
            </button>
            <p className="muted small text-center">{t('الحجز ببلاش. بتدفع للحلاق بعد ما تخلص.')}</p>
            <button type="button" className="btn ghost" onClick={() => goStep(2)}>{t('رجوع')}</button>
          </div>
          </>)}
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
