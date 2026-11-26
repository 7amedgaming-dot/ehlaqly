'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, guestSignIn, hasSession, myProfile } from '@/lib/sb';
import { errorCode } from '@/lib/errors';
import { MAX_PEOPLE, SERVICE_ICON, STYLES, styleName } from '@/lib/catalog';
import { PHONE_RE, onlyDigits } from '@/lib/format';
import { usePrefs } from '@/components/PrefsProvider';
import { fmtNum } from '@/lib/i18n';
import type { ServiceOffer } from '@/components/barber/StructuredOffer';
import type { ShopPackage } from '@/components/barber/ServicePackages';
import Icon from '@/components/Icon';
import LiveReviews from '@/components/LiveReviews';
import { Stamps } from '@/components/LoyaltyCard';
import { DAY_NAME, WEEK, hoursText, type DayHours } from '@/components/barber/HoursEditor';
import { flushPush } from '@/lib/push';
import { BarberAvatar, BarberCard, FavButton, type Barber } from '@/components/Favorites';

type Svc = { key: string; name: string; duration_min: number; price: number };
type PublicShop = {
  id: string; slug: string; name: string; area: string; lat: number; lng: number; hours: string; offer: string | null;
  photos: string[]; rating_avg: number; rating_count: number; is_open: boolean; bookable: boolean;
  services: Svc[]; chairs: { id: string; barber: string; status: string }[]; queue_len: number; free_chairs: number;
  google_place_id: string | null; mode?: 'simple' | 'system'; home_service?: boolean; loyalty10?: boolean; badge?: boolean;
  pay?: { vodafone: boolean; instapay: boolean; card: boolean } | null;
};
type Google = {
  google: string; address?: string | null; rating?: number | null; ratingCount?: number; mapsUrl?: string | null;
  openNow?: boolean | null; week?: string[]; photos?: { name: string; author: string; authorUri: string | null }[];
};
type Slot = { at: string; free: number };
const KEEP = (slug: string) => `ehlaqly:pick:${slug}`;
const CHAIR_LABEL: Record<string, string> = { free: 'فاضي', busy: 'بيحلق', waiting: 'مستني زبون', off: 'استراحة' };
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const dayName = (d: Date, i: number) => (i === 0 ? 'النهارده' : i === 1 ? 'بكرة' : d.toLocaleDateString('ar-EG', { weekday: 'long', timeZone: 'Africa/Cairo' }));
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** 0 = Sunday, in Cairo time (same as the database's days off). */
const cairoDow = (d: Date) => WEEKDAYS.indexOf(d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Africa/Cairo' }));
const hm = (iso: string) => new Date(iso).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/**
 * A real shop's page: everything about the shop first (photos, place, hours, chairs, prices, payment),
 * then booking — now, or on a chosen day and time. The barber confirms the request.
 */
export default function LiveShop({ slug, preview = false }: { slug: string; preview?: boolean }) {
  const { t, prefs: { lang } } = usePrefs();
  const [currentOffer, setCurrentOffer] = useState<ServiceOffer | null>(null);
  const [packages, setPackages] = useState<ShopPackage[]>([]);
  const router = useRouter();
  const [shop, setShop] = useState<PublicShop | null | undefined>(undefined);
  const [g, setG] = useState<Google | null>(null);
  const [week, setWeek] = useState<DayHours[]>([]);
  const [photo, setPhoto] = useState(0);
  const [people, setPeople] = useState(1);
  const [members, setMembers] = useState<string[][]>([[]]);
  const [looks, setLooks] = useState<{ style: string; note: string }[]>([{ style: '', note: '' }]);
  const [loyalty, setLoyalty] = useState<{ stamps: number; free_next: boolean } | null>(null);
  const [active, setActive] = useState(0);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [day, setDay] = useState(0);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [needPhone, setNeedPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [barbers, setBarbers] = useState<Barber[]>([]);
  const [pref, setPref] = useState<string | null>(null);
  const [own, setOwn] = useState<Record<string, string>>({});   // service key → the one barber who does it   // chosen barber (chair id), null = whoever is free

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 86400000)), []);

  useEffect(() => {
    call<PublicShop | null>(preview ? 'shop_public_preview' : 'shop_public', { p_slug: slug }).then(async (s) => {
      const offer = s ? await call<ServiceOffer | null>('shop_service_offer_get', { p_shop: s.id }).catch(() => null) : null;
      setCurrentOffer(offer);
      setShop(s && offer ? { ...s, services: s.services.map((service) => service.key === offer.service_key ? { ...service, price: offer.price } : service) } : s);
      if (s && !preview) call<{ stamps: number; free_next: boolean } | null>('shop_loyalty', { p_shop: s.id }).then(setLoyalty).catch(() => {});
      if (s) void call<ShopPackage[]>('shop_packages_list', { p_shop: s.id }).then(setPackages).catch(() => setPackages([]));
      if (s && !s.is_open) setWhen('later');
      if (s) call<DayHours[]>('shop_hours_get', { p_shop: s.id }).then(setWeek).catch(() => {});
      if (s) call<Barber[]>(preview ? 'shop_barbers_preview' : 'shop_barbers', { p_shop: s.id }).then(setBarbers).catch(() => {});
      if (s && !preview) call<{ key: string; chair_id: string | null }[]>('shop_custom_services', { p_shop: s.id })
        .then((l) => setOwn(Object.fromEntries(l.filter((c) => c.chair_id).map((c) => [c.key, c.chair_id!])))).catch(() => {});
      if (s?.google_place_id) fetch(`/api/place?id=${encodeURIComponent(s.google_place_id)}`).then((r) => r.json()).then(setG).catch(() => {});
    }).catch(() => setShop(null));
    if (preview) return;
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEEP(slug)) || 'null') as { people: number; members: string[][]; when?: 'now' | 'later'; at?: string | null; pref?: string | null } | null;
      if (kept) { setPeople(kept.people); setMembers(kept.members); if (kept.when) setWhen(kept.when); if (kept.at) setAt(kept.at); if (kept.pref) setPref(kept.pref); }
      const asked = new URLSearchParams(location.search).get('barber');
      if (asked && /^[0-9a-f-]{36}$/.test(asked)) setPref(asked);
    } catch { /* nothing kept */ }
    hasSession().then(async (yes) => {
      setSignedIn(yes);
      if (!yes) return;
      const p = await myProfile();
      if (p) { setName(p.full_name ?? ''); setPhone(p.phone ?? ''); setNeedPhone(!p.phone); }
    }).catch(() => {});
  }, [slug, preview]);

  useEffect(() => {
    if (preview) return;
    try { sessionStorage.setItem(KEEP(slug), JSON.stringify({ people, members, when, at, pref })); } catch { /* ignore */ }
  }, [slug, people, members, when, at, pref, preview]);

  const bySvc = useMemo(() => new Map((shop?.services ?? []).map((s) => [s.key, s])), [shop]);
  // the longest person's services: the appointment holds the chair that long (+5 minutes, in the database)
  const minutes = Math.max(0, ...members.slice(0, people).map((m) => m.reduce((a, k) => a + (bySvc.get(k)?.duration_min ?? 0), 0)));

  useEffect(() => {
    if (preview || !shop || when !== 'later') return;
    setSlots(null);
    call<Slot[]>('shop_slots', { p_shop: shop.id, p_day: dayKey(days[day]), p_minutes: minutes || 30 }).then(setSlots).catch(() => setSlots([]));
  }, [shop, when, day, days, minutes, preview]);
  // the chosen time stopped fitting (other services, or someone booked it): choose again
  useEffect(() => {
    if (at && slots && !slots.some((x) => x.at === at && x.free >= people)) setAt(null);
  }, [slots, at, people]);

  // the shop's basic service is chosen already, so booking can be one tap
  useEffect(() => {
    const first = shop?.services.find((s) => s.key === 'hair')?.key ?? shop?.services[0]?.key;
    if (first) setMembers((cur) => cur.map((m) => (m.length ? m : [first])));
  }, [shop]);
  const orders = members.slice(0, people);
  const totals = orders.map((m) => m.reduce((a, k) => ({ price: a.price + (bySvc.get(k)?.price ?? 0), min: a.min + (bySvc.get(k)?.duration_min ?? 0) }), { price: 0, min: 0 }));
  const total = totals.reduce((a, t) => a + t.price, 0);
  // barbers who do every chosen service and work that day (Cairo weekday of the visit)
  const visitDow = cairoDow(when === 'later' && at ? new Date(at) : new Date());
  const wanted = [...new Set(orders.flat())];
  const fits = (b: Barber) => !b.days_off.includes(visitDow) && wanted.every((k) => b.services.some((x) => x.key === k));
  const tied = wanted.map((k) => own[k]).find(Boolean) ?? null;   // a barber's own service is booked with them
  const chosen = barbers.find((b) => b.chair_id === (tied ?? pref)) ?? null;
  const prefOk = !chosen || fits(chosen);

  if (shop === undefined) return <div className="c-pad"><div className="empty">بنفتح المحل...</div></div>;
  if (shop === null) {
    return <div className="c-pad"><div className="empty">المحل ده مش متاح على احلقلي دلوقتي.<Link className="btn sm" href={preview ? "/barber" : "/explore"}>{t(preview ? "ارجع للوحة المحل" : "شوف الحلاقين القريبين")}</Link></div></div>;
  }

  const resize = (n: number) => {
    const next = Math.max(1, Math.min(MAX_PEOPLE, n));
    setPeople(next);
    setMembers((cur) => Array.from({ length: next }, (_, i) => cur[i] ?? []));
    setLooks((cur) => Array.from({ length: next }, (_, i) => cur[i] ?? { style: '', note: '' }));
    setActive((a) => Math.min(a, next - 1));
  };
  const toggle = (k: string) => setMembers((cur) => cur.map((m, i) => {
    if (i !== active) return m;
    if (m.includes(k)) return m.filter((x) => x !== k);
    if (k === 'both') return [...m.filter((x) => x !== 'hair' && x !== 'beard'), k];
    if (k === 'hair' || k === 'beard') return [...m.filter((x) => x !== 'both'), k];
    if (own[k]) setPref(own[k]);
    return [...m, k];
  }));

  const send = async () => {
    setErr(null);
    if (when === 'later' && !at) return setErr('اختار الساعة.');
    if (!prefOk) return setErr(`${chosen!.barber} مش متاح للخدمات أو اليوم ده. اختار حلاق تاني أو «أي حلاق».`);
    if (!signedIn || needPhone) {
      if (name.trim().length < 2) return setErr('اكتب اسمك.');
      if (!PHONE_RE.test(phone)) return setErr('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.');
    }
    setBusy(true);
    try {
      if (!signedIn || needPhone) { await guestSignIn(name, phone); setSignedIn(true); setNeedPhone(false); }
      const requestId = `r-${shop.id.slice(0, 8)}-${Date.now().toString(36)}`;
      const r = await call<{ request_id: string }>('book', {
        p_shop: shop.id, p_members: orders, p_pref_chair: tied ?? (chosen ? chosen.chair_id : null), p_mode: 'walk', p_travel_min: 10, p_request_id: requestId,
        p_at: when === 'later' ? at : null,
      });
      const picked = looks.slice(0, people);
      if (picked.some((l) => l.style || l.note.trim())) await call('set_request_style', { p_request: r.request_id, p_items: picked }).catch(() => {});
      try { sessionStorage.removeItem(KEEP(slug)); localStorage.setItem('ehlaqly:request', r.request_id); } catch { /* ignore */ }
      flushPush();
      router.push(`/r/${r.request_id}`);
    } catch (e) {
      setErr((e as Error).message);
      const code = errorCode(e);
      if (code === 'booking_active') {
        try { const last = localStorage.getItem('ehlaqly:request'); if (last) router.push(`/r/${last}`); } catch { /* ignore */ }
      }
      if (code === 'slot_full') call<Slot[]>('shop_slots', { p_shop: shop.id, p_day: dayKey(days[day]), p_minutes: minutes || 30 }).then(setSlots).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const mapsUrl = g?.mapsUrl ?? `https://www.google.com/maps/search/?api=1&query=${shop.lat},${shop.lng}${shop.google_place_id ? `&query_place_id=${shop.google_place_id}` : ''}`;
  const gallery = [...shop.photos.map((src) => ({ src, credit: null as null | { author: string; authorUri: string | null } })),
    ...(g?.photos ?? []).map((p) => ({ src: `/api/places/photo?name=${encodeURIComponent(p.name)}`, credit: { author: p.author, authorUri: p.authorUri } }))];
  const freeNow = shop.chairs.filter((c) => c.status === 'free').length;
  const open = g?.openNow ?? shop.is_open;
  const d = 0.004;
  const osm = `https://www.openstreetmap.org/export/embed.html?bbox=${shop.lng - d},${shop.lat - d},${shop.lng + d},${shop.lat + d}&layer=mapnik&marker=${shop.lat},${shop.lng}`;
  const shown = gallery[Math.min(photo, gallery.length - 1)];

  return (
    <div className="c-pad">
      {!preview && <Link href="/explore" className="back"><Icon name="arrowBack" size={20} />رجوع</Link>}

      <div className="shop-gallery">
        {shown ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shown.src} alt={`صورة ${shop.name}`} />
            {gallery.length > 1 && (
              <div className="gallery-dots" role="tablist" aria-label="صور المحل">
                {gallery.map((_, i) => <button key={i} className={i === photo ? 'on' : ''} onClick={() => setPhoto(i)} aria-label={`صورة ${i + 1}`} />)}
              </div>
            )}
            {shown.credit && <small className="gallery-credit">Google Maps{shown.credit.author ? ` · ${shown.credit.author}` : ''}</small>}
          </>
        ) : (
          <div className="gallery-empty"><Icon name="store" size={44} /><span className="muted small">لسه المحل ما رفعش صور</span></div>
        )}
      </div>

      <div className="grid gap-1.5">
        <h1 className="title big">{shop.name}{shop.badge && <span className="badge-ok" title="فريق احلقلي اتأكد من المحل"><Icon name="shield" size={16} />موثّق</span>}</h1>
        <span className="row small">
          <span className="rate"><Icon name="star" size={16} />{shop.rating_count ? Number(shop.rating_avg).toFixed(1) : 'جديد'}</span>
          <span className="muted">({shop.rating_count} تقييم على احلقلي){g?.rating ? ` · ${g.rating.toFixed(1)} على Google (${g.ratingCount})` : ''}</span>
        </span>
        <span className="between"><span className={`status ${open ? 'ok' : 'off'}`}><i aria-hidden="true" />{open ? 'مفتوح دلوقتي' : 'مقفول دلوقتي'}</span>{!preview && <FavButton shopId={shop.id} />}</span>
        {currentOffer && <span className="offer"><Icon name="gift" size={17} />
          {t('عرض {service} بـ {price} جنيه', { service: bySvc.get(currentOffer.service_key)?.name ?? '', price: fmtNum(currentOffer.price, lang) })}
        </span>}
        {!currentOffer && shop.offer && <span className="offer"><Icon name="gift" size={17} />{shop.offer}</span>}
      </div>
      <div className="actions two">
        {!preview && <a href="#book" className="btn"><Icon name="ticket" size={18} />احجز دورك</a>}
        <a className="btn ghost" href={mapsUrl} target="_blank" rel="noreferrer"><Icon name="external" size={18} />شاهد المكان</a>
      </div>

      <section className="card info-grid">
        <div className="info-item"><Icon name="pin" size={20} /><span><b>المكان</b><span className="muted small">{g?.address || shop.area || 'على الخريطة'}</span></span></div>
        <div className="info-item"><Icon name="clock" size={20} /><span><b>المواعيد</b>{week.length === 7
          ? <span className="week-hours small">{WEEK.map((d) => { const h = week.find((x) => x.dow === d)!; return <span key={d} className={d === cairoDow(new Date()) ? 'today' : ''}><b>{DAY_NAME[d]}</b> {hoursText(h)}</span>; })}</span>
          : <span className="muted small">{shop.hours || 'كلّم المحل'}</span>}</span></div>
        <div className="info-item"><Icon name="chair" size={20} /><span><b>{shop.chairs.length} {shop.chairs.length === 1 ? 'كرسي' : 'كراسي'}</b><span className="muted small">{shop.is_open ? (freeNow ? `${freeNow} فاضي دلوقتي` : `${shop.queue_len} في الدور`) : 'المحل مقفول'}</span></span></div>
        <div className="info-item"><Icon name="cash" size={20} /><span><b>الدفع</b><span className="muted small">{['كاش', shop.pay?.vodafone && 'فودافون كاش', shop.pay?.instapay && 'إنستاباي', shop.pay?.card && 'فيزا'].filter(Boolean).join(' · ')}</span></span></div>
        {shop.home_service && <div className="info-item"><Icon name="home" size={20} /><span><b>بيروح البيوت</b>{!preview && <Link className="small underline" href="/visit">اطلب حلاق للبيت</Link>}</span></div>}
        {shop.loyalty10 && shop.mode !== 'simple' && <div className="info-item"><Icon name="gift" size={20} /><span><b>الحلاقة العاشرة ببلاش</b><span className="muted small">مع احلقلي</span></span></div>}
      </section>

      {g?.week && g.week.length > 0 && (
        <details className="card"><summary><b>مواعيد الأسبوع</b> <span className="muted small">(من Google)</span></summary>
          <ul className="week-hours">{g.week.map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}

      <section className="card grid gap-2">
        <b>الحلاقين</b>
        {barbers.length
          ? barbers.map((b) => <BarberCard key={b.chair_id} b={b} open={shop.is_open} preview={preview} />)
          : shop.chairs.map((c) => (
            <div key={c.id} className="between small"><span><Icon name="user" size={16} /> {c.barber}</span>
              <span className={`pill ${c.status === 'free' ? 'ok' : c.status === 'busy' ? 'busy' : c.status === 'waiting' ? 'warn' : 'off'}`}>{shop.is_open ? CHAIR_LABEL[c.status] : '—'}</span></div>
          ))}
      </section>

      <section className="card grid gap-1.5">
        <b>الأسعار</b>
        {packages.map((p) => <div className="note grid" key={p.key}>
          <b>{p.name}</b><span>{p.names.join(' + ')}</span>
          {p.saving > 0 && <span>{t('وفّرت {price} جنيه', { price: fmtNum(p.saving, lang) })}</span>}
        </div>)}
        {shop.services.map((sv) => (
          <div key={sv.key} className="price-line">
            <span><Icon name={SERVICE_ICON[sv.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={18} /> {sv.name}</span>
            <span className="muted small">{sv.duration_min} دقيقة</span>
            <b className="num">{sv.price} جنيه</b>
          </div>
        ))}
      </section>

      {signedIn && loyalty && <Stamps stamps={loyalty.stamps} freeNext={loyalty.free_next} />}

      <LiveReviews shopId={shop.id} avg={Number(shop.rating_avg)} count={shop.rating_count} />

      <section className="shop-map">
        <iframe title={`مكان ${shop.name} على الخريطة`} src={osm} loading="lazy" />
        <small className="muted">الخريطة © مساهمو OpenStreetMap</small>
      </section>

      {preview ? null : !shop.bookable ? (
        <p className="note warn"><span>المحل ده مش بياخد حجوزات من احلقلي دلوقتي.</span></p>
      ) : (
        <>
          <h2 id="book" className="step-title"><span className="step-no num">1</span>عايز تروح امتى؟</h2>
          <div className="seg two">
            <button type="button" className={`seg-btn${when === 'now' ? ' on' : ''}`} disabled={!shop.is_open} onClick={() => setWhen('now')} aria-pressed={when === 'now'}>
              <Icon name="walk" size={24} />دلوقتي<span className="muted small">{shop.is_open ? 'أول دور' : 'المحل مقفول'}</span></button>
            <button type="button" className={`seg-btn${when === 'later' ? ' on' : ''}`} onClick={() => setWhen('later')} aria-pressed={when === 'later'}>
              <Icon name="clock" size={24} />اختار يوم وساعة<span className="muted small">ميعاد</span></button>
          </div>
          {when === 'later' && (
            <div className="grid gap-2">
              <div className="day-pick">{days.map((dd, i) => (
                <button type="button" key={i} className={`day-btn${day === i ? ' on' : ''}`} onClick={() => { setDay(i); setAt(null); }}>
                  <b>{dayName(dd, i)}</b><span className="num small">{dd.toLocaleDateString('ar-EG', { day: 'numeric', month: 'numeric', timeZone: 'Africa/Cairo' })}</span>
                </button>
              ))}</div>
              {slots === null ? <div className="muted small">بنشوف المواعيد الفاضية...</div>
                : slots.length ? (
                  <div className="slot-grid">{slots.map((s) => {
                    const full = s.free < people;
                    return (
                      <button type="button" key={s.at} className={`slot${at === s.at ? ' on' : ''}`} disabled={full} onClick={() => setAt(s.at)} aria-pressed={at === s.at}>
                        <span className="num">{hm(s.at)}</span>{full && <small>مليان</small>}
                      </button>
                    );
                  })}</div>
                ) : <div className="muted small">مفيش مواعيد فاضية اليوم ده. اختار يوم تاني.</div>}
              <span className="muted small">الميعاد بياخد {minutes || 30} دقيقة للخدمة + 5 دقايق، وبعده بيبدأ الميعاد اللي بعده.</span>
            </div>
          )}

          <details className="card book-more">
          <summary><b>{people > 1 ? `${people} أفراد` : 'فرد واحد'} · {orders.map((m) => m.map((k) => bySvc.get(k)?.name).join(' + ') || '—').join(' / ')}{chosen ? ` · ${chosen.barber}` : ''}</b>
            <span className="muted small"> (غيّر الخدمة أو العدد أو الحلاق)</span></summary>
          <h2 className="step-title"><span className="step-no num">2</span>كام فرد؟ <span className="muted small">(اختياري)</span></h2>
          <div className="people-pick" role="group" aria-label="عدد الأفراد">
            <button className="step" onClick={() => resize(people - 1)} disabled={people <= 1} aria-label="أقل"><Icon name="minus" size={26} /></button>
            <div className="people-mid">
              <span className="people-icons" aria-hidden="true">{Array.from({ length: people }, (_, i) => <Icon key={i} name="user" size={22} />)}</span>
              <b className="num">{people === 1 ? 'فرد واحد' : people === 2 ? 'فردين' : `${people} أفراد`}</b>
            </div>
            <button className="step" onClick={() => resize(people + 1)} disabled={people >= MAX_PEOPLE} aria-label="أكتر"><Icon name="plus" size={26} /></button>
          </div>
          {people > 1 && (
            <div className="person-tabs" role="tablist">
              {orders.map((_, i) => (
                <button key={i} role="tab" aria-selected={active === i} className={`person-tab${active === i ? ' on' : ''}`} onClick={() => setActive(i)}>
                  <Icon name="user" size={18} />الفرد {i + 1}{orders[i].length ? ' ✓' : ''}
                </button>
              ))}
            </div>
          )}

          <h2 className="step-title"><span className="step-no num">3</span>{people > 1 ? `خدمات الفرد ${active + 1}` : 'الخدمات'} <span className="muted small">(اختياري)</span></h2>
          <div className="svc-grid three">
            {shop.services.map((sv) => {
              const on = orders[active]?.includes(sv.key);
              return (
                <button key={sv.key} className={`svc${on ? ' on' : ''}`} onClick={() => toggle(sv.key)} aria-pressed={on}>
                  {on && <span className="svc-check" aria-hidden="true"><Icon name="check" size={14} /></span>}
                  <span className="svc-ico" aria-hidden="true"><Icon name={SERVICE_ICON[sv.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={24} /></span>
                  <b>{sv.name}</b>
                  <span className="num">{sv.price} جنيه</span>
                </button>
              );
            })}
          </div>
          {/* services are optional: skip, and the barber decides with you in the shop */}
          {orders[active]?.length ? (
            <button type="button" className="link-btn small" style={{ justifySelf: 'start' }}
              onClick={() => setMembers((cur) => cur.map((m, i) => (i === active ? [] : m)))}>تخطي (هحدد الخدمة في المحل)</button>
          ) : <span className="muted small">من غير خدمة: هتحددها مع الحلاق في المحل، والحجز بياخد نص ساعة.</span>}

          {orders[active]?.some((k) => ['hair', 'both', 'kids', 'beard'].includes(k)) && (
            <div className="card grid gap-2 style-pick">
              <b className="row"><Icon name="scissors" size={18} />شكل القصة{people > 1 ? ` للفرد ${active + 1}` : ''} <span className="muted small">(اختياري)</span></b>
              <div className="style-grid">
                {STYLES.filter((st) => (st.beard ? orders[active].some((k) => k === 'beard' || k === 'both') : orders[active].some((k) => k !== 'beard'))).map((st) => {
                  const on = looks[active]?.style === st.key;
                  return (
                    <button key={st.key} type="button" className={`style-chip${on ? ' on' : ''}`} aria-pressed={on}
                      onClick={() => setLooks((cur) => cur.map((l, i) => (i === active ? { ...l, style: on ? '' : st.key } : l)))}>
                      <b>{st.name}</b><span>{st.en}</span>
                    </button>
                  );
                })}
              </div>
              <input className="input" maxLength={200} placeholder="ملاحظة للحلاق (مثلاً: خفيف من فوق، سيب الطول)" value={looks[active]?.note ?? ''}
                onChange={(e) => setLooks((cur) => cur.map((l, i) => (i === active ? { ...l, note: e.target.value } : l)))} />
            </div>
          )}

          {barbers.length > 1 && (
            <>
              <h2 className="step-title"><span className="step-no num">4</span>عايز حلاق معيّن؟ <span className="muted small">(اختياري)</span></h2>
              <div className="barber-pick" role="radiogroup" aria-label="الحلاق">
                <button type="button" role="radio" aria-checked={!chosen} disabled={!!tied} className={`barber-opt${!chosen ? ' on' : ''}`} onClick={() => setPref(null)}>
                  <span className="barber-ava empty" style={{ width: 44, height: 44 }} aria-hidden="true"><Icon name="users" size={22} /></span><b>أي حلاق</b><span className="muted small">أسرع دور</span>
                </button>
                {barbers.map((b) => {
                  const ok = fits(b);
                  return (
                    <button type="button" key={b.chair_id} role="radio" aria-checked={chosen?.chair_id === b.chair_id} disabled={(!ok || (!!tied && tied !== b.chair_id)) && chosen?.chair_id !== b.chair_id}
                      className={`barber-opt${chosen?.chair_id === b.chair_id ? ' on' : ''}`} onClick={() => setPref(b.chair_id)}>
                      <BarberAvatar b={b} size={44} /><b>{b.barber}</b>
                      <span className="muted small">{!ok ? (b.days_off.includes(visitDow) ? 'إجازة اليوم ده' : 'مش بيعمل الخدمة دي') : b.skills[0] ?? 'متاح'}</span>
                    </button>
                  );
                })}
              </div>
              {tied && chosen ? <span className="muted small">الخدمة دي بيعملها {chosen.barber}، فالحجز معاه.</span>
                : chosen && <span className="muted small">لو اخترت حلاق معيّن، ممكن تستنى أكتر لحد ما يفضى.</span>}
            </>
          )}

          </details>

          <h2 className="step-title"><span className="step-no num">2</span>اسمك ورقمك</h2>
          <div className="summary">
            {chosen && <div className="sum-row"><span>الحلاق</span><b>{chosen.barber}</b></div>}
            <div className="sum-row"><span>الميعاد</span><b>{when === 'now' ? 'دلوقتي · أول دور' : at ? `${dayName(days[day], day)} الساعة ${hm(at)}` : 'لسه ما اخترتش'}</b></div>
            {orders.map((m, i) => (
              <div key={i} className="picked-line">
                {people > 1 && <b>الفرد {i + 1}</b>}
                {m.length ? m.map((k) => <span key={k}>{bySvc.get(k)?.name}</span>) : <span className="muted">لسه ما اخترتش</span>}
                {looks[i]?.style && <span className="pill app">{styleName(looks[i].style)}</span>}
                <b className="num">{totals[i].price} جنيه</b>
              </div>
            ))}
            <div className="sum-row"><span>الحساب كله</span><b className="num">{total} جنيه</b></div>
            {(!signedIn || needPhone) && (
              <div className="grid gap-2">
                <span className="small">من غير كلمة سر. المحل بيكلمك على الرقم ده.</span>
                <div className="field"><label htmlFor="bk-name">اسمك</label><input id="bk-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" /></div>
                <div className="field"><label htmlFor="bk-phone">رقم موبايلك</label><input id="bk-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(onlyDigits(e.target.value).slice(0, 11))} autoComplete="tel" /></div>
              </div>
            )}
            <p className="note"><Icon name="bell" size={18} /><span>{when === 'later'
              ? 'الطلب بيروح للحلاق يأكد الميعاد. رقم دورك بيظهر قبل ميعادك بربع ساعة.'
              : shop.mode === 'simple'
                ? 'الطلب بيروح للحلاق على موبايله. لما يقبل هيظهرلك رقمك، والمحل هيكلمك على رقمك.'
                : 'الطلب بيروح للحلاق يأكده. رقم الدور ووقتك بيظهروا بعد ما يقبل.'}</span></p>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn xl" onClick={send} disabled={busy || (when === 'later' && !at)}>
              {busy ? 'بنبعت الطلب...' : when === 'later' && !at ? 'اختار الساعة' : when === 'later' ? 'احجز الميعاد' : people > 1 ? `احجز لـ ${people} أفراد` : 'احجز دورك'}
            </button>
            <p className="muted small text-center">الحجز ببلاش. بتدفع للحلاق بعد ما تخلص.</p>
          </div>
        </>
      )}
    </div>
  );
}
