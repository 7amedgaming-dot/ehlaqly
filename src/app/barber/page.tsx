'use client';
import { onlyDigits } from '@/lib/format';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { call, hasSession, isAnonymous, myProfile, sb, sbAvailable, type SignInWays } from '@/lib/sb';
import GmailGate, { PhoneGate } from '@/components/GmailGate';
import { CAIRO_AREAS } from '@/lib/areas';
import { deskAllows } from '@/lib/desk-access';
import { usePrefs, useT } from '@/components/PrefsProvider';
import { fmtNum } from '@/lib/i18n';
import { bookingWhatsApp } from '@/components/barber/request-contacts';
import DailyTools, { BusyReply } from '@/components/barber/DailyTools';
import Icon from '@/components/Icon';
import BarberHomeVisits, { HomeServiceSetting } from '@/components/BarberHomeVisits';
import { formatPlanEgp, MAIN_KEYS, PLAN_COPY, SERVICES, SERVICE_KEYS, TIER_LABEL, styleName, svcList } from '@/lib/catalog';
import { launchOffer, ticketsText, type PublicPlan } from '@/lib/plans';
import type { PlanKey } from '@/lib/types';
import { isPhone } from '@/lib/phone';
import { flushPush } from '@/lib/push';
import NotifyPrompt from '@/components/NotifyPrompt';
import { useDeskInfo } from '@/components/barber/ReceiptDesk';
import ShopEditor from '@/components/barber/ShopEditor';
import { useLive } from '@/lib/live';
import Subscribe from '@/components/barber/Subscribe';
import BreaksEditor from '@/components/barber/BreaksEditor';
import ServiceDurations from '@/components/barber/ServiceDurations';
import ServicePackages from '@/components/barber/ServicePackages';
import StructuredOffer from '@/components/barber/StructuredOffer';
import BarberProfileEditor from '@/components/barber/BarberProfileEditor';
import LinkWays from '@/components/LinkWays';
import ChangePassword from '@/components/ChangePassword';
import LinkedAccounts from '@/components/LinkedAccounts';
import HomeLogo from '@/components/HomeLogo';
import HeaderTools from '@/components/HeaderTools';
import SupportLinks from '@/components/SupportLinks';
import FollowUs from '@/components/FollowUs';
import { CheckIn, OffersPanel, QrPanel, ReferralPanel, ReviewsPanel, TeamPanel } from '@/components/barber/ShopTools';
import Dashboard, { type Go } from '@/components/barber/Dashboard';
import Pos from '@/components/barber/Pos';
import { ItemsManager, ServicesManager } from '@/components/barber/Catalog';
import Customers from '@/components/barber/Customers';
import Reports from '@/components/barber/SalesReport';
import { Invoices } from '@/components/barber/Invoice';
import { bookedPrices, type Prefill } from '@/components/barber/pos-lib';
import Usage from '@/components/barber/Usage';
import SimpleStats from '@/components/barber/SimpleStats';
import Customize, { ReceiptHeader, ReceiptNote, useCustom } from '@/components/barber/Customize';
import Accounts from '@/components/barber/Accounts';
import { ExpensesPanel } from '@/components/barber/ShopTools';
import { MANAGE_ON_WEB, useNative } from '@/lib/useNative';
import './barber.css';

type MyShop = {
  id: string; slug: string; name: string; is_verified: boolean; is_open: boolean; owner: boolean; state: string;
  plan: PlanKey; tier: 1 | 2 | 3; mode: 'simple' | 'system'; plan_name: string; limit: number | null; used: number; auto_accept: boolean; home_service: boolean; home_radius_km: number;
};
type Req = { request_id: string; name: string; expires_at: string; proposed_at: string | null; people: number; requested_at: string; scheduled_at: string | null; price: number; duration_min: number; members: { services: string[]; price: number; style?: string | null; note?: string | null }[]; no_shows: number; visits: number; free_visit?: boolean };
type Accepted = { id: string; no: number | null; name: string; phone: string; services: string[]; price: number; status: string; scheduled_at: string | null; style?: string | null; note?: string | null; free_visit?: boolean };
type State = {
  chairs: { id: string; position: number; barber: string; status: string }[];
  queue: { id: string; no: number; start_min: number; name: string | null; services: string[] | null; checked_in: boolean | null }[];
};
const REASONS = ['المحل زحمة دلوقتي', 'الحلاق مش موجود', 'هنقفل قريب'];
const svcName = (k: string[]) => svcList(k);
const dayTime = (iso: string) => new Date(iso).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
const hmOnly = (iso: string) => new Date(iso).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
const time = (iso: string) => new Date(iso).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/**
 * The barber's screen on the real database. Sign in → register the shop and pick its tier →
 *  • الفئة التالتة (محل بسيط): requests on the phone like a ride app — accept, call the customer, close it.
 *  • الفئة التانية / الأولى (بسيستم): requests (or auto-accept), chairs and queue.
 * New requests ring and show a notification while this screen is open.
 */
export default function BarberPage() {
  const translate = useT();
  const [shops, setShops] = useState<MyShop[] | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [gmail, setGmail] = useState(true);
  const [phoneOk, setPhoneOk] = useState(true);   // a barber account needs a phone number too
  const load = useCallback(async () => {
    if (!sbAvailable) { setSignedIn(false); return; }
    // a customer's no-password session on this device is not a barber account
    const yes = (await hasSession()) && !(await isAnonymous().catch(() => false));
    setSignedIn(yes);
    if (!yes) return;
    const list = await call<MyShop[]>('my_shops').catch(() => []);
    if (!list.length) {
      setGmail(await call<boolean>('my_has_gmail').catch(() => true));
      const w = await call<SignInWays>('my_sign_in_ways').catch(() => null);
      setPhoneOk(!w || w.login === 'phone' || !!w.phone);
    }
    setShops(list);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (signedIn === null || (signedIn && shops === null)) return <Frame signedIn={false}><div className="empty">{translate('بنفتح...')}</div></Frame>;
  if (!signedIn) {
    return (
      <Frame signedIn={false}>
        <div className="card grid gap-3 text-center" style={{ maxWidth: 480, margin: '0 auto' }}>
          <span className="who-ico" style={{ justifySelf: 'center' }}><Icon name="scissors" size={40} /></span>
          <h1 className="h3">{translate('حساب الحلاق')}</h1>
          <p className="muted">{translate('اعمل حساب برقم موبايلك أو ادخل بحسابك، وبعدها سجّل محلك.')}</p>
          <Link className="btn lg" href="/login?as=barber">{translate('اعمل حساب حلاق')}</Link>
          <Link className="btn ghost" href="/login?as=barber&mode=signin">{translate('عندي حساب، ادخل')}</Link>
        </div>
      </Frame>
    );
  }
  if (!shops!.length && !gmail) return <Frame signedIn><GmailGate onDone={load} /></Frame>;
  if (!shops!.length && !phoneOk) return <Frame signedIn><PhoneGate onDone={load} /></Frame>;
  if (!shops!.length) return <Frame signedIn><JoinOrRegister onDone={load} /></Frame>;
  const shop = shops![0];
  return <Frame signedIn><Desk shop={shop} reload={load} /></Frame>;
}

function Frame({ children, signedIn }: { children: React.ReactNode; signedIn: boolean }) {
  const t = useT();
  return (
    <div className="dash">
      <header className="dash-top">
        <div className="dash-inner dash-head">
          <HomeLogo sub="حساب المحل" />
          <span className="row">{signedIn && <HeaderTools />}{signedIn && <button className="btn sm ghost" onClick={() => sb().auth.signOut().then(() => location.assign('/login'))}>{t('خروج')}</button>}</span>
        </div>
      </header>
      <main className="dash-inner dash-body">{children}</main>
    </div>
  );
}

/** The plans with prices, from the database (plans_public): the only place prices live. */
function usePublicPlans(enabled = true) {
  const [plans, setPlans] = useState<PublicPlan[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (enabled) call<PublicPlan[]>('plans_public').then(setPlans).catch(() => setFailed(true)); }, [enabled]);
  return { plans, failed };
}

/** Tier cards: what each tier is for, its price and monthly customers. Loads the plans unless given them. */
function TierPick({ value, onPick, loaded }: { value: PlanKey; onPick: (k: PlanKey) => void; loaded?: { plans: PublicPlan[] | null; failed: boolean } }) {
  const translate = useT();
  const own = usePublicPlans(!loaded);
  const { plans, failed } = loaded ?? own;
  const native = useNative();
  if (!plans) return <div className="empty small" aria-busy={!failed}>{failed ? 'مقدرناش نجيب الباقات. جرّب تاني.' : 'بنجيب الباقات...'}</div>;
  return (
    <div className="tier-pick">
      {plans.map((p) => (
        <button type="button" key={p.key} className={`tier-card${value === p.key ? ' on' : ''}`} onClick={() => onPick(p.key)} aria-pressed={value === p.key}>
          <span className="tier-no">{TIER_LABEL[p.tier]}</span>
          <b>{translate(p.name)}</b>
          {!native && <span className="tier-price num">{formatPlanEgp(p.month.egp)} <span className="muted small">{translate('في الشهر')}</span></span>}
          {!native && <span className="pill ok" style={{ justifySelf: 'start' }}>{launchOffer(p)}</span>}
          <span className="small">{ticketsText(p)}</span>
          <span className="muted small">{PLAN_COPY[p.key]?.blurb}</span>
        </button>
      ))}
    </div>
  );
}

function RegisterShop({ onDone }: { onDone: () => void }) {
  const translate = useT();
  const [me, setMe] = useState<{ full_name: string; phone: string | null } | null>(null);
  const [f, setF] = useState({ phone: '', shop: '', area: '', hours: '12 ظ – 12 بالليل', chairs: '' });
  const [tier, setTier] = useState<PlanKey>('start');
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(SERVICE_KEYS.map((k) => [k, MAIN_KEYS.includes(k) ? String(SERVICES[k].basePrice) : ''])));
  const [loc, setLoc] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void myProfile().then((p) => { setMe(p); if (p?.phone) setF((x) => ({ ...x, phone: p.phone! })); }); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const here = () => navigator.geolocation?.getCurrentPosition(
    (p) => setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, label: 'مكان المحل من الموبايل' }),
    () => setErr('مقدرناش نحدد المكان. اختار المنطقة.'),
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!isPhone(f.phone)) return setErr('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.');
    if (f.shop.trim().length < 2) return setErr('اكتب اسم المحل.');
    if (!loc) return setErr('حدد مكان المحل.');
    const name = me?.full_name || 'صاحب المحل';
    const barbers = [name, ...f.chairs.split(/[،,\n]/)].map((x) => x.trim()).filter(Boolean);
    const priced: Record<string, number> = {};
    for (const k of SERVICE_KEYS) { const v = Number(prices[k]); if (v > 0) priced[k] = Math.round(v); }
    if (!Object.keys(priced).length) return setErr('حط سعر خدمة واحدة على الأقل.');
    setBusy(true);
    try {
      const sid = await call<string>('register_owner', {
        p_name: name, p_phone: f.phone, p_shop_name: f.shop, p_area: f.area || loc.label, p_lat: loc.lat, p_lng: loc.lng,
        p_hours: f.hours, p_barbers: barbers, p_prices: priced,
      });
      await call('shop_choose_tier', { p_shop: sid, p_plan: tier });
      onDone();
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <form className="grid gap-3" onSubmit={submit} noValidate style={{ maxWidth: 640 }}>
      <h1 className="h3">{translate('سجّل محلك على احلقلي')}{me?.full_name ? `، يا ${me.full_name}` : ''}</h1>
      <span className="muted small">{translate('بعد ما تسجّل، فريق احلقلي بيراجع المحل ويفعّله. أول شهر ببلاش من يوم التفعيل، وأول شهر تدفعه بنص السعر.')}</span>
      <h2 className="step-title"><span className="step-no num">1</span>{translate('نوع محلك')}</h2>
      <TierPick value={tier} onPick={setTier} />
      <h2 className="step-title"><span className="step-no num">2</span>{translate('بيانات المحل')}</h2>
      <div className="card grid gap-2.5">
        <input className="input" placeholder={translate('اسم المحل')} value={f.shop} onChange={set('shop')} aria-label={translate('اسم المحل')} />
        {!me?.phone && <input className="input num" dir="ltr" inputMode="numeric" placeholder={translate('رقم موبايلك 01xxxxxxxxx')} value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: onlyDigits(e.target.value).slice(0, 11) }))} aria-label={translate('رقم موبايلك')} />}
        <input className="input" placeholder={translate('العنوان (الشارع والمنطقة)')} value={f.area} onChange={set('area')} aria-label={translate('العنوان')} />
        <b className="small">{translate('مكان المحل')}</b>
        <button type="button" className="btn ghost" onClick={here}><Icon name="pin" size={18} />{translate('أنا في المحل دلوقتي')}</button>
        <div className="area-picker">{CAIRO_AREAS.map((a) => <button type="button" key={a.name} className={`chip${loc?.label === a.name ? ' on' : ''}`} onClick={() => setLoc({ lat: a.lat, lng: a.lng, label: a.name })}>{a.name}</button>)}</div>
        {loc && <span className="small">✓ {loc.label}</span>}
        <input className="input" placeholder={translate('المواعيد')} value={f.hours} onChange={set('hours')} aria-label={translate('المواعيد')} />
        {tier !== 'start' && <input className="input" placeholder={translate('أسماء الحلاقين التانيين (افصل بفاصلة)')} value={f.chairs} onChange={set('chairs')} aria-label={translate('الحلاقين')} />}
      </div>
      <h2 className="step-title"><span className="step-no num">3</span>{translate('أسعارك (بالجنيه)')}</h2>
      <div className="card grid gap-2">
        {SERVICE_KEYS.map((k) => (
          <label key={k} className="price-row"><span>{SERVICES[k].name}</span><input className="input num" dir="ltr" inputMode="numeric" placeholder="—" value={prices[k]} onFocus={(e) => e.target.select()} onChange={(e) => setPrices((x) => ({ ...x, [k]: onlyDigits(e.target.value).slice(0, 4) }))} /></label>
        ))}
        <span className="muted small">{translate('سيب الخانة فاضية لو مش بتعمل الخدمة دي.')}</span>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn lg" disabled={busy}>{busy ? 'بنسجّل...' : 'سجّل المحل'}</button>
    </form>
  );
}

/** Rings, vibrates and shows a system notification when new requests arrive (while the screen is open). */
function useNewRequestAlert(ids: string[]) {
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const fresh = seen.current ? ids.filter((x) => !seen.current!.has(x)) : [];
    seen.current = new Set(ids);
    document.title = ids.length ? `(${ids.length}) طلبات · احلقلي` : 'احلقلي';
    if (!fresh.length) return;
    try {
      const ctx = new AudioContext();
      [0, 0.25, 0.5].forEach((t) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(ctx.destination);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15);
      });
    } catch { /* sound blocked until the page is tapped once */ }
    navigator.vibrate?.([200, 100, 200]);
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification('طلب حجز جديد', { body: 'افتح احلقلي واقبل أو ارفض.', icon: '/icon.svg', tag: 'ehlaqly-request' }); } catch { /* ignore */ }
    }
  }, [ids]);
}

function useDesk(shop: MyShop, withState: boolean) {
  const [reqs, setReqs] = useState<Req[]>([]);
  const [accepted, setAccepted] = useState<Accepted[]>([]);
  const [st, setSt] = useState<State | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [r, a, s] = await Promise.all([
        call<Req[]>('shop_requests', { p_shop: shop.id }),
        call<Accepted[]>('shop_accepted', { p_shop: shop.id }),
        withState ? call<State>('shop_state', { p_shop: shop.id }) : Promise.resolve(null),
      ]);
      setReqs(r); setAccepted(a); setSt(s);
    } catch (e) { setMsg((e as Error).message); }
  }, [shop.id, withState]);
  // instant on any change to this shop's bookings or a new notification for me; slow poll as a safety net
  useLive(load, [{ table: 'tickets', filter: `shop_id=eq.${shop.id}` }, { table: 'mine' }], 30000);
  useNewRequestAlert(reqs.map((r) => r.request_id));
  const act = async (fn: string, args: Record<string, unknown>, ok?: string) => {
    try {
      const r = await call<{ numbers?: number[] } | null>(fn, args);
      setMsg(ok ? ok + (r?.numbers ? ` · الأرقام: ${r.numbers.map((n) => `#${n}`).join(' و')}` : '') : null);
      flushPush();
      await load(); return true;
    } catch (e) { setMsg((e as Error).message); return false; }
  };
  return { reqs, accepted, st, msg, setMsg, act };
}
type Act = ReturnType<typeof useDesk>['act'];

/** Who is this customer: new, a regular, or someone who booked before and didn't come. */
function History({ r }: { r: Req }) {
  const translate = useT();
  if (r.no_shows > 0) return <span className="pill warn"><Icon name="alert" size={14} />{translate('مجاش')}{' '}{r.no_shows.toLocaleString('ar-EG')}{' '}{translate('مرة قبل كده')}</span>;
  if (r.visits > 0) return <span className="pill ok"><Icon name="heart" size={14} />{translate('جالك')}{' '}{r.visits.toLocaleString('ar-EG')}{' '}{translate('مرة')}</span>;
  return <span className="pill app">{translate('زبون جديد')}</span>;
}

function RequestCard({ r, act, big, shopId, owner, reasons, reloadReasons }: {
  r: Req; act: Act; big?: boolean; shopId: string; owner: boolean; reasons: string[]; reloadReasons: () => Promise<void>;
}) {
  const translate = useT();
  const { t, prefs: { lang } } = usePrefs();
  const [now, setNow] = useState(Date.now);
  const [suggest, setSuggest] = useState(false);
  const [suggestion, setSuggestion] = useState('');
  const [newReason, setNewReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((Date.parse(r.expires_at) - now) / 1000));
  const clock = fmtNum(Math.floor(seconds / 60), lang) + ':' + String(seconds % 60).padStart(2, '0')
    .replace(/[0-9]/g, (digit) => fmtNum(Number(digit), lang));
  const saveReason = async (reason: string, keep: boolean) => {
    setBusy(true); setReasonError(null);
    try {
      await call('shop_reject_reason_set', { p_shop: shopId, p_reason: reason, p_keep: keep });
      await reloadReasons();
      if (keep) setNewReason('');
    } catch (e) { setReasonError((e as Error).message); }
    finally { setBusy(false); }
  };
  const [rejecting, setRejecting] = useState(false);
  return (
    <div className={`card grid gap-2 req-card${big ? ' big' : ''}`}>
      <div className="between"><b style={{ fontSize: big ? 20 : 17 }}>{r.name}{r.people > 1 ? ` · ${r.people} أفراد` : ''}</b><span className="num" style={{ fontSize: big ? 20 : 16 }}>{r.price}{' '}{translate('جنيه')}</span></div>
      <div className="row flex-wrap"><History r={r} />
        {r.scheduled_at ? <span className="appt"><Icon name="clock" size={16} />{translate('ميعاد:')}{' '}{dayTime(r.scheduled_at)}</span> : <span className="appt now"><Icon name="walk" size={16} />{translate('جاي دلوقتي')}</span>}</div>
      {r.free_visit && <span className="pill warn"><Icon name="gift" size={14} />{translate('الزيارة دي ببلاش (كارت الولاء)')}</span>}
      {r.members.map((m, i) => (
        <span key={i} className="small">{r.people > 1 ? `الفرد ${i + 1}: ` : ''}{svcName(m.services)}
          {m.style && <> · <b className="style-tag">{styleName(m.style)}</b></>}{m.note && <span className="muted"> · «{m.note}»</span>}</span>
      ))}
      <span className="muted small">
        {seconds ? <>{t('الوقت المتبقي')} <bdi className="num" role="timer">{clock}</bdi></> : t('وقت الطلب خلص.')}
      </span>
      {r.proposed_at && !!seconds && <span className="note">{t('اقترحت {time}. مستني رد الزبون.', { time: dayTime(r.proposed_at) })}</span>}
      {suggest && !!seconds && <form className="grid gap-2" onSubmit={async (event) => {
        event.preventDefault(); setBusy(true);
        try {
          if (await act('shop_offer_booking_time', { p_request: r.request_id, p_at: suggestion }, t('اتبعت الميعاد للزبون.'))) setSuggest(false);
        } finally { setBusy(false); }
      }}>
        <label className="field">{t('الميعاد الجديد بتوقيت القاهرة')}<input className="input" type="datetime-local" dir="ltr" step={300} required value={suggestion} onChange={(e) => setSuggestion(e.target.value)} /></label>
        <div className="row"><button type="submit" className="btn sm" disabled={busy}>{t('ابعت الميعاد')}</button>
          <button type="button" className="btn sm ghost" onClick={() => setSuggest(false)}>{t('رجوع')}</button></div>
      </form>}
      {!!seconds && !suggest && (rejecting ? (
        <div className="grid gap-2">
          <div className="chips">{[...new Set([...REASONS, ...reasons])].map((x) =>
            <span key={x} className="row">
              <button type="button" className="chip" onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: false, p_reason: x }, 'اترفض الطلب.')}>{t(x)}</button>
              {owner && reasons.includes(x) && <button type="button" className="icon-btn" aria-label={t('شيل سبب {reason}', { reason: x })} disabled={busy} onClick={() => void saveReason(x, false)}><Icon name="x" size={16} /></button>}
            </span>)}</div>
          {owner && <div className="row">
            <input className="input" aria-label={t('سبب رفض جديد')} placeholder={t('سبب رفض جديد')} maxLength={100} value={newReason} onChange={(e) => setNewReason(e.target.value)} />
            <button type="button" className="btn sm ghost" disabled={busy || !newReason.trim()} onClick={() => void saveReason(newReason, true)}>{t('احفظ السبب')}</button>
          </div>}
          {reasonError && <p className="err" role="alert">{reasonError}</p>}
          <button className="btn sm ghost" onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: false, p_reason: '' }, 'اترفض الطلب.')}>{translate('ارفض من غير سبب')}</button>
          <BusyReply send={(reason) => act('shop_respond', { p_request: r.request_id, p_accept: false, p_reason: reason }, 'اترفض الطلب.')} />
          <button className="btn sm ghost" onClick={() => setRejecting(false)}>{translate('رجوع')}</button>
        </div>
      ) : (
        <div className="actions two">
          <button className={`btn big-ok${big ? ' xl' : ''}`} onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: true }, 'اتقبل الطلب')}><Icon name="check" size={24} />{translate('اقبل')}</button>
          <button className={`btn big-no${big ? ' xl' : ''}`} onClick={() => setRejecting(true)}><Icon name="x" size={24} />{translate('ارفض')}</button>
          <button type="button" className="btn sm ghost" onClick={() => setSuggest(true)}>{t('اقترح ميعاد تاني')}</button>
        </div>
      ))}
    </div>
  );
}

/** Big on/off switch: is the shop taking requests now. */
function OpenSwitch({ shop, act }: { shop: MyShop; act: Act }) {
  const translate = useT();
  const t = useT();
  const [open, setOpen] = useState(shop.is_open);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOpen(shop.is_open), [shop.id, shop.is_open]);
  if (!shop.owner || !shop.is_verified) return null;
  return (
    <button className={`open-switch${open ? ' on' : ''}`} role="switch" aria-checked={open} aria-label={t('استقبال طلبات دلوقتي')} disabled={busy}
      onClick={async () => {
        setBusy(true);
        try { if (await act('shop_update', { p_shop: shop.id, p_is_open: !open }, open ? 'المحل اتقفل للطلبات.' : 'المحل مفتوح للطلبات.')) setOpen(!open); }
        finally { setBusy(false); }
      }}>
      <span className="knob" /><span>{open ? translate('مفتوح') : translate('مقفول')}</span>
    </button>
  );
}

function ShopHead({ shop, act, onPlan }: { shop: MyShop; act: Act; onPlan: () => void }) {
  const translate = useT();
  const t = useT();
  return (
    <div className="desk-head">
      <div className="between">
        <div className="grid">
          <h1 className="h3">{shop.name}</h1>
          <span className="small muted">{t(shop.plan_name)}</span>
        </div>
        {shop.is_verified && <OpenSwitch shop={shop} act={act} />}
      </div>
      <Usage used={shop.used} limit={shop.limit} owner={shop.owner} onPlan={onPlan} />
      {!shop.is_verified && <span className="muted small">{t(shop.mode === 'simple' ? 'المحل لسه بيتراجع. عدّل بياناتك وأسعارك لحد ما يتفعّل.' : 'المحل لسه بيتراجع. تقدر تستخدم الفواتير والتقارير من دلوقتي.')}</span>}
      {shop.state === 'ended' && <span className="note warn"><span>{translate('الاشتراك خلص، فالمحل مش ظاهر للزباين.')}</span></span>}
      {shop.owner && shop.state !== 'active' && <button className="btn" onClick={onPlan}><Icon name="gift" size={20} />{t('الباقة')}</button>}
    </div>
  );
}

type Tab = 'dash' | 'more' | 'stats' | Go;
const MORE: { k: Go; label: string; icon: string }[] = [
  { k: 'accounts', label: 'الحسابات', icon: 'wallet' },
  { k: 'report', label: 'التقارير', icon: 'chart' },
  { k: 'invoices', label: 'الفواتير', icon: 'ticket' },
  { k: 'customers', label: 'الزباين', icon: 'users' },
  { k: 'services', label: 'الخدمات', icon: 'scissors' },
  { k: 'products', label: 'المنتجات', icon: 'store' },
  { k: 'drinks', label: 'المشروبات', icon: 'drop' },
  { k: 'home', label: 'حلاقة في البيت', icon: 'home' },
  { k: 'custom', label: 'تخصيص', icon: 'sliders' },
  { k: 'shop', label: 'إعدادات المحل', icon: 'gear' },
];

/** Bottom tab bar with big icons, like a phone app. */
function DeskNav({ tab, setTab, simple, badge, more, show }: { tab: Tab; setTab: (t: Tab) => void; simple: boolean; badge: number; more: typeof MORE; show: (k: Go) => boolean }) {
  const t = useT();
  // «محل بسيط»: three big buttons. The system tiers: five, the rest under «المزيد».
  const items: { k: Tab; label: string; icon: string }[] = simple ? [
    { k: 'requests', label: 'الطلبات', icon: 'bell' },
    { k: 'stats', label: 'الأرقام', icon: 'chart' },
    { k: 'shop', label: 'المحل', icon: 'store' },
  ] : [
    { k: 'dash', label: 'الرئيسية', icon: 'store' },
    { k: 'requests', label: 'الطلبات', icon: 'bell' },
    { k: 'pos', label: 'بيع', icon: 'receipt' },
    show('queue') ? { k: 'queue', label: 'الدور', icon: 'chair' } : { k: 'report', label: 'التقارير', icon: 'chart' },
    { k: 'more', label: 'المزيد', icon: 'sliders' },
  ];
  const on = (k: Tab) => tab === k || (k === 'more' && more.some((m) => m.k === tab) && !items.some((i) => i.k === tab));
  return (
    <nav className={`desk-nav${simple ? ' three' : ''}`} aria-label={t('أقسام المحل')}>
      {items.map((i) => (
        <button key={i.k} className={`${on(i.k) ? 'on' : ''}${i.k === 'pos' ? ' main' : ''}`} onClick={() => setTab(i.k)} aria-label={t(i.label)} aria-current={on(i.k) ? 'page' : undefined}>
          <span className="ico"><Icon name={i.icon} size={i.k === 'pos' ? 28 : 24} />{i.k === 'requests' && badge > 0 && <span className="badge num">{badge}</span>}</span>
          <span>{t(i.label)}</span>
        </button>
      ))}
    </nav>
  );
}

/**
 * The shop's desk, by tier. «محل بسيط»: الطلبات · الأرقام · ملفي. The system tiers:
 *  الرئيسية (today's numbers, what's next, every section) · الطلبات (accept / reject, call, close)
 *  بيع (the POS: services, products, drinks → invoice) · الدور (system tiers) or البيت (simple)
 *  المزيد: reports, invoices, customers, services, products, drinks and the shop settings.
 */
function Desk({ shop, reload }: { shop: MyShop; reload: () => void }) {
  const translate = useT();
  const t = useT();
  const [dirty, setDirty] = useState(false);
  const leave = () => !dirty || window.confirm(t('في تغييرات لسه ما اتحفظتش. تخرج؟'));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const [reasons, setReasons] = useState<string[]>([]);
  const reloadReasons = useCallback(async () => setReasons(await call<string[]>('shop_reject_reasons_get', { p_shop: shop.id })), [shop.id]);
  useEffect(() => { void reloadReasons().catch(() => {}); }, [reloadReasons]);
  const simple = shop.mode === 'simple';
  const chain = shop.tier === 1;
  const native = useNative();
  const { custom, reload: reloadCustom } = useCustom(shop.id);
  // the invoice settings (tax / service %, header line) from «إعدادات الحسابات»
  const [acc, setAcc] = useState<{ tax_pct: number; service_pct: number; receipt_header: string } | null>(null);
  useEffect(() => { void call<{ tax_pct: number; service_pct: number; receipt_header: string }>('acc_settings_get', { p_shop: shop.id }).then(setAcc).catch(() => setAcc(null)); }, [shop.id]);
  // what this tier may open; «محل كبير» may also hide sections it does not use
  const show = (k: Go) => {
    return deskAllows(shop, k) && (k === 'custom' || !chain || !custom.hide.includes(k));
  };
  const more = MORE.filter((m) => show(m.k));
  const { reqs, accepted, st, msg, setMsg, act } = useDesk(shop, !simple);
  const { info, reload: reloadInfo } = useDeskInfo(shop.id);
  const [tab, setTabRaw] = useState<Tab>(simple ? 'requests' : 'dash');
  const setTab = (t: Tab) => { if (t === tab || !leave()) return; setDirty(false); setTabRaw(t); window.scrollTo({ top: 0 }); };
  const [prefill, setPrefill] = useState<Prefill>(null);
  const [section, setSection] = useState<string>(shop.owner || simple ? 'info' : 'reviews');
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 5000); return () => clearTimeout(t); }, [msg, setMsg]);

  // «خلص» closes the booking (the customer is free to book again, the queue moves) and opens it in the POS
  // at its booked prices; paying there marks it paid with the invoice. Left unbilled, it waits on the dashboard.
  const finish = async (a: Accepted) => {
    if (!(await act('shop_close_ticket', { p_ticket: a.id, p_outcome: 'done' }, 'خلص. اعمل الفاتورة.'))) return;
    const prices = bookedPrices(a.services, (k) => info?.services.find((s) => s.key === k)?.price ?? 0, a.price);
    const free = a.free_visit ? prices[a.services[0]] ?? 0 : 0;
    setPrefill({ ticketId: a.id, name: a.name, phone: a.phone, services: a.services, prices, discount: Math.min(free, a.price) });
    setTab('pos');
  };
  const bill = (p: Prefill) => { setPrefill(p); setTab('pos'); };

  return (
    <ReceiptNote.Provider value={chain ? custom.receipt_note : ''}>
    <ReceiptHeader.Provider value={acc?.receipt_header ?? ''}>
    <div className={`desk${tab === 'pos' ? ' wide' : ''}${simple ? ' simple' : ''}`}>
      {!shop.owner && tab === 'dash' && <CheckIn shopId={shop.id} />}
      {(tab === 'dash' || tab === 'requests' || tab === 'shop' || tab === 'stats') && <ShopHead shop={shop} act={act} onPlan={() => { setTab('shop'); setSection('plan'); setTimeout(() => document.getElementById('plan')?.scrollIntoView({ behavior: 'smooth' }), 50); }} />}
      {(tab === 'dash' || (simple && tab === 'requests')) && <DailyTools key={shop.id} shopId={shop.id} shopName={shop.name} owner={shop.owner} />}
      {(tab === 'dash' || tab === 'requests') && <NotifyPrompt text="شغّل الإشعارات عشان كل طلب جديد يرن على موبايلك حتى لو احلقلي مقفول." />}

      {tab === 'dash' && !simple && <Dashboard shopId={shop.id} simple={simple} onGo={setTab} onBill={bill} show={show} chain={chain} />}
      {tab === 'stats' && <SimpleStats shopId={shop.id} />}
      {tab === 'stats' && shop.owner && <StartExpenses shopId={shop.id} />}
      {tab === 'accounts' && !simple && <Accounts shopId={shop.id} />}
      {tab === 'custom' && chain && <Customize shopId={shop.id} owner={shop.owner} custom={custom} onSaved={() => void reloadCustom()} />}
      {tab === 'pos' && !simple && <Pos shopId={shop.id} info={info} prefill={prefill} onClearPrefill={() => setPrefill(null)} acc={acc} />}
      {tab === 'more' && (
        <div className="grid gap-3">
          <h2 className="desk-h"><Icon name="sliders" size={22} />{translate('المزيد')}</h2>
          <div className="more-grid">{more.map((m) => <button key={m.k} className="dash-tile" onClick={() => setTab(m.k)}><Icon name={m.icon} size={26} /><span>{translate(m.label)}</span></button>)}</div>
        </div>
      )}
      {tab === 'invoices' && !simple && <Invoices shopId={shop.id} />}
      {tab === 'customers' && !simple && <Customers shopId={shop.id} />}
      {tab === 'services' && <ServicesManager shopId={shop.id} owner={shop.owner} onChange={() => void reloadInfo()} />}
      {tab === 'products' && !simple && <ItemsManager key="p" shopId={shop.id} owner={shop.owner} kind="product" />}
      {tab === 'drinks' && !simple && <ItemsManager key="d" shopId={shop.id} owner={shop.owner} kind="drink" />}
      {msg && <p className="note toast-note" role="status"><span>{msg}</span></p>}

      {tab === 'requests' && (
        <>
          {!simple && (
            <p className={`note ${shop.auto_accept ? 'ok' : ''}`}><Icon name={shop.auto_accept ? 'check' : 'bell'} size={18} />
              <span>{shop.auto_accept ? 'القبول التلقائي شغال: كل حجز بيدخل الدور على طول.' : 'كل حجز لازم تأكده الأول. تقدر تغيّر ده من «المحل».'}</span></p>
          )}
          <h2 className="desk-h"><Icon name="bell" size={22} />{translate('طلبات جديدة (')}{reqs.length.toLocaleString('ar-EG')})</h2>
          {reqs.length ? reqs.map((r) => <RequestCard key={r.request_id} r={r} act={act} big={simple} shopId={shop.id} owner={shop.owner} reasons={reasons} reloadReasons={reloadReasons} />)
            : <div className="empty-ico"><Icon name="bell" size={40} /><span>{translate('مستني طلبات... أول ما زبون يطلب هيرن هنا.')}</span></div>}

          {accepted.length > 0 && <h2 className="desk-h"><Icon name="users" size={22} />{translate('اتقبلوا (')}{accepted.length.toLocaleString('ar-EG')})</h2>}
          {accepted.map((a) => (
            <div key={a.id} className="card grid gap-2 acc-card">
              <div className="between"><b>{a.no != null && a.status !== 'booked' ? `#${a.no} · ` : ''}{a.name}</b><span className="num">{a.price}{' '}{translate('جنيه')}</span></div>
              {a.scheduled_at && <span className="appt"><Icon name="clock" size={16} />{translate('ميعاد:')}{' '}{dayTime(a.scheduled_at)}</span>}
              <span className="small">{svcName(a.services)}{a.style && <> · <b className="style-tag">{styleName(a.style)}</b></>}{a.note && <span className="muted"> · «{a.note}»</span>}</span>
              {a.free_visit && <span className="pill warn"><Icon name="gift" size={14} />{translate('ببلاش: الزيارة العاشرة')}</span>}
              <div className="icon-actions">
                <a className="ia call" href={`tel:${a.phone}`}><Icon name="phone" size={24} /><span>{translate('اتصل')}</span></a>
                {bookingWhatsApp(a.phone) && <a className="ia call" href={bookingWhatsApp(a.phone)!} target="_blank" rel="noreferrer">
                  <Icon name="chat" size={24} /><span>{t('واتساب')}</span>
                </a>}
                {a.status === 'booked' ? (
                  <button className="ia no" onClick={() => act('shop_close_ticket', { p_ticket: a.id, p_outcome: 'cancel' }, 'الميعاد اتلغى واتبلغ الزبون.')}><Icon name="x" size={24} /><span>{translate('الغي')}</span></button>
                ) : (
                  <>
                    <button className="ia ok" onClick={() => finish(a)}><Icon name="check" size={24} /><span>{translate('خلص واحسب')}</span></button>
                    <button className="ia no" onClick={() => act('shop_close_ticket', { p_ticket: a.id, p_outcome: 'no_show' }, 'اتسجل إنه مجاش.')}><Icon name="alert" size={24} /><span>{translate('مجاش')}</span></button>
                  </>
                )}
              </div>
            </div>
          ))}
          {(!simple || shop.home_service) && (
            <>
              <h2 className="desk-h"><Icon name="home" size={22} />{translate('طلبات البيت')}</h2>
              <BarberHomeVisits shopId={shop.id} enabled={shop.home_service} />
            </>
          )}
        </>
      )}

      {tab === 'home' && (
        <>
          <h2 className="desk-h"><Icon name="home" size={22} />{translate('حلاقة في البيت')}</h2>
          <HomeServiceSetting shopId={shop.id} on={shop.home_service} radius={shop.home_radius_km} owner={shop.owner} onChange={reload} />
          <BarberHomeVisits shopId={shop.id} enabled={shop.home_service} />
        </>
      )}

      {tab === 'queue' && st && <QueueTab st={st} act={act} />}

      {tab === 'report' && !simple && <Reports shopId={shop.id} owner={shop.owner} />}

      {tab === 'shop' && (
        <div className="grid gap-3">
          <div className="tool-tabs" role="tablist">
            {(simple
              ? (shop.owner ? [['info', 'بيانات المحل', 'store'], ['me', 'ملفي', 'user'], ['plan', 'الباقة', 'wallet']] : [['info', 'بيانات المحل', 'store'], ['me', 'ملفي', 'user']])
              : shop.owner
              ? [['info', 'بيانات المحل', 'store'], ['offers', 'عروض', 'bell'], ['team', 'الفريق', 'users'], ['me', 'الحلاقين', 'user'], ['reviews', 'التقييمات', 'star'], ['qr', 'QR والشاشة', 'ticket'], ['plan', 'الاشتراك', 'wallet']]
              : [['me', 'ملفي', 'user'], ['reviews', 'التقييمات', 'star'], ['qr', 'QR والشاشة', 'ticket'], ['info', 'بيانات المحل', 'store']]
            ).map(([k, l, i]) => (
              <button key={k} role="tab" aria-selected={section === k} className={`tool-tab${section === k ? ' on' : ''}`} onClick={() => { if (section !== k && leave()) { setDirty(false); setSection(k); } }}><Icon name={i} size={20} />{t(l)}</button>
            ))}
          </div>
          {section === 'plan' && shop.owner && (
            <>
              <section id="plan" className="grid gap-3">{native
                ? <p className="note"><Icon name="wallet" size={18} /><span><b>{t(shop.plan_name)}</b><br />{MANAGE_ON_WEB}</span></p>
                : <Subscribe shopId={shop.id} onChange={reload} />}</section>
              {!simple && <ReferralPanel shopId={shop.id} />}
              {shop.state === 'trial' && <section className="card"><TierChange shop={shop} reload={reload} /></section>}
            </>
          )}
          {section === 'offers' && shop.owner && !simple && (<><OffersPanel shopId={shop.id} /><LoyaltySetting shopId={shop.id} /></>)}
          {section === 'team' && shop.owner && !simple && <TeamPanel shopId={shop.id} shopName={shop.name} />}
          {section === 'me' && <><BarberProfileEditor shopId={shop.id} owner={shop.owner} /><ChangePassword /><LinkedAccounts /><LinkWays /></>}
          {section === 'reviews' && <ReviewsPanel shopId={shop.id} owner={shop.owner} />}
          {section === 'qr' && <QrPanel slug={shop.slug} name={shop.name} shopId={shop.id} info={info} />}
          {section === 'info' && (
            <>
              {shop.owner && <ServiceDurations key={shop.id} shopId={shop.id} />}
              {shop.owner && <ServicePackages key={shop.id} shopId={shop.id} onSave={() => void reloadInfo()} />}
              {shop.owner && <StructuredOffer key={shop.id} shopId={shop.id} info={info} onSave={() => void reloadInfo()} />}
              {!simple && <AcceptSetting shop={shop} act={act} reload={reload} />}
              {(simple || !show('home')) && (
                <section className="card grid gap-2">
                  <h2 className="desk-h"><Icon name="home" size={22} />{translate('حلاقة في البيت')}</h2>
                  <HomeServiceSetting shopId={shop.id} on={shop.home_service} radius={shop.home_radius_km} owner={shop.owner} onChange={reload} />
                </section>
              )}
              <ShopEditor key={shop.id} shopId={shop.id} info={info} owner={shop.owner} onDirty={setDirty} onSaved={() => { void reloadInfo(); reload(); }} />
              {shop.owner && <BreaksEditor key={shop.id} shopId={shop.id} />}
              {simple && <QrPanel slug={shop.slug} name={shop.name} shopId={shop.id} info={info} showScreen={false} />}
            </>
          )}
          {(shop.owner || shop.is_verified) && <Link href={`/barber/preview/shop/${shop.slug}`} className="btn ghost"><Icon name="external" size={18} />{t('شوف صفحة محلك زي الزبون')}</Link>}
          <section className="card grid gap-2"><b className="row"><Icon name="chat" size={20} />{translate('محتاج مساعدة؟')}</b><SupportLinks /></section>
          <FollowUs />
          <button className="btn ghost danger" onClick={() => sb().auth.signOut().then(() => location.assign('/login'))}><Icon name="logout" size={18} />{t('خروج')}</button>
        </div>
      )}
      <DeskNav tab={tab} setTab={setTab} simple={simple} badge={reqs.length} more={more} show={show} />
    </div>
    </ReceiptHeader.Provider>
    </ReceiptNote.Provider>
  );
}

function AcceptSetting({ shop, act, reload }: { shop: MyShop; act: Act; reload: () => void }) {
  const translate = useT();
  const [auto, setAuto] = useState(shop.auto_accept);
  const pick = async (on: boolean) => {
    if (await act('shop_set_auto_accept', { p_shop: shop.id, p_on: on }, on ? 'القبول التلقائي اشتغل.' : 'كل حجز هيستنى تأكيدك.')) { setAuto(on); reload(); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="check" size={22} />{translate('إزاي الحجوزات تدخل؟')}</h2>
      <label className="opt-row"><input type="radio" name="accept" checked={!auto} onChange={() => pick(false)} disabled={!shop.owner} />
        <span><b>{translate('أأكد الأول')}</b><span className="muted small">{translate('كل طلب بيرن عندك وإنت تقبل أو ترفض.')}</span></span></label>
      <label className="opt-row"><input type="radio" name="accept" checked={auto} onChange={() => pick(true)} disabled={!shop.owner} />
        <span><b>{translate('اقبل تلقائي')}</b><span className="muted small">{translate('الحجز يدخل الدور على طول ويوصلك إشعار. لو الباقة اتملت بيستنى تأكيدك.')}</span></span></label>
      {!shop.owner && <span className="muted small">{translate('صاحب المحل بس اللي يغيّر الإعدادات.')}</span>}
    </section>
  );
}

function QueueTab({ st, act }: { st: State; act: Act }) {
  const translate = useT();
  return (
    <>
      <h2 className="desk-h"><Icon name="chair" size={22} />{translate('الكراسي')}</h2>
      <div className="bchairs">
        {st.chairs.map((c) => (
          <div key={c.id} className={`bchair ${c.status}`}>
            <div className="row"><Icon name="chair" size={22} /><b className="flex-1">{c.barber}</b>
              <span className={`pill ${c.status === 'busy' ? 'busy' : c.status === 'free' ? 'ok' : c.status === 'waiting' ? 'warn' : 'off'}`}>
                {c.status === 'busy' ? 'بيحلق' : c.status === 'free' ? 'فاضي' : c.status === 'waiting' ? 'مستني زبون' : 'استراحة'}</span></div>
            <div className="bc-actions">
              {c.status === 'busy' && <button className="btn sm" onClick={() => act('shop_finish', { p_chair: c.id })}><Icon name="check" size={16} />{translate('خلص')}</button>}
              {c.status === 'free' && <button className="btn sm" onClick={() => act('shop_start_next', { p_chair: c.id })}><Icon name="scissors" size={16} />{translate('ابدأ اللي عليه الدور')}</button>}
              {c.status === 'waiting' && <>
                <button className="btn sm" onClick={() => act('shop_arrived', { p_chair: c.id })}>{translate('وصل، ابدأ')}</button>
                <button className="btn sm danger" onClick={() => act('shop_no_show', { p_chair: c.id })}>{translate('مجاش')}</button>
              </>}
              {(c.status === 'free' || c.status === 'off') && <button className="btn sm ghost" onClick={() => act('shop_toggle_break', { p_chair: c.id })}>{c.status === 'off' ? 'رجع للشغل' : 'استراحة'}</button>}
            </div>
          </div>
        ))}
      </div>
      <h2 className="desk-h"><Icon name="users" size={22} />{translate('الدور (')}{st.queue.length.toLocaleString('ar-EG')})</h2>
      {st.queue.length ? st.queue.map((q) => (
        <div key={q.id} className="qitem"><span className="qno num">#{q.no}</span>
          <div className="qmain"><b>{q.name}</b>{q.services ? svcName(q.services) : ''}{' '}{translate('· يبدأ بعد حوالي')}{' '}{Math.ceil(q.start_min)}{' '}{translate('دقيقة')}</div>
          {q.checked_in === false && <span className="pill warn">{translate('لسه موصلش')}</span>}
        </div>
      )) : <div className="empty-ico"><Icon name="users" size={40} /><span>{translate('الدور فاضي.')}</span></div>}
    </>
  );
}

/** During the free trial the owner can switch tier freely. */
function TierChange({ shop, reload }: { shop: MyShop; reload: () => void }) {
  const translate = useT();
  const [pick, setPick] = useState<PlanKey>(shop.plan);
  const [err, setErr] = useState<string | null>(null);
  const loaded = usePublicPlans();
  return (
    <div className="grid gap-2">
      <b>{translate('غيّر نوع محلك (ببلاش في فترة التجربة)')}</b>
      <TierPick value={pick} onPick={setPick} loaded={loaded} />
      {err && <p className="err">{err}</p>}
      {pick !== shop.plan && <button className="btn" onClick={() => call('shop_choose_tier', { p_shop: shop.id, p_plan: pick }).then(reload).catch((e) => setErr((e as Error).message))}>{translate('غيّر لـ')}{' '}{translate(loaded.plans?.find((p) => p.key === pick)?.name ?? 'الفئة دي')}</button>}
    </div>
  );
}

/** Owner turns the loyalty card on/off: every 10th finished visit is free (the first service). */
function LoyaltySetting({ shopId }: { shopId: string }) {
  const translate = useT();
  const [on, setOn] = useState<boolean | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void sb().from('shops').select('loyalty10').eq('id', shopId).maybeSingle().then(({ data }) => setOn(!!data?.loyalty10)); }, [shopId]);
  if (on === null) return null;
  const flip = async () => {
    setErr(null);
    try { await call('shop_set_loyalty', { p_shop: shopId, p_on: !on }); setOn(!on); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="gift" size={22} />{translate('كارت الولاء')}</h2>
      <label className="opt-row"><input type="checkbox" checked={on} onChange={flip} />
        <span><b>{translate('الحلاقة العاشرة ببلاش')}</b><span className="muted small">{translate('الزبون بياخد ختم مع كل زيارة بتخلص. في الزيارة العاشرة أول خدمة بتبقى ببلاش، والطلب بيظهرلك عليه «ببلاش». ده بيرجّع الزباين ليك.')}</span></span></label>
      {err && <p className="err">{err}</p>}
    </section>
  );
}

/** No shop yet: register your own shop, or join a shop you work at with its code. */
function JoinOrRegister({ onDone }: { onDone: () => void }) {
  const translate = useT();
  const [mode, setMode] = useState<'own' | 'join'>('own');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const join = async () => {
    setErr(null); setBusy(true);
    try {
      const me = await myProfile();
      if (!me?.phone) throw new Error('كمّل بيانات حسابك (الاسم والرقم) الأول.');
      await call('join_as_worker', { p_name: me.full_name, p_phone: me.phone, p_code: code });
      onDone();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="grid gap-3">
      <div className="seg two">
        <button className={`seg-btn${mode === 'own' ? ' on' : ''}`} onClick={() => setMode('own')}><Icon name="store" size={26} />{translate('عندي محل')}</button>
        <button className={`seg-btn${mode === 'join' ? ' on' : ''}`} onClick={() => setMode('join')}><Icon name="users" size={26} />{translate('بشتغل في محل')}</button>
      </div>
      {mode === 'own' ? <RegisterShop onDone={onDone} /> : (
        <div className="card grid gap-3" style={{ maxWidth: 480 }}>
          <h1 className="h3">{translate('انضم لمحل بكود')}</h1>
          <span className="muted small">{translate('اطلب كود الانضمام من صاحب المحل (هتلاقيه عنده في «المحل» ← «الفريق»).')}</span>
          <input className="input num" dir="ltr" placeholder={translate('الكود')} value={code} maxLength={12} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn lg" disabled={busy || code.length < 6} onClick={join}>{busy ? 'بنضيفك...' : 'انضم'}</button>
        </div>
      )}
    </div>
  );
}

/** «محل بسيط»: write down expenses (rent, bills...) and see the month's income minus expenses. */
function StartExpenses({ shopId }: { shopId: string }) {
  const translate = useT();
  const [tick, setTick] = useState(0);
  const [r, setR] = useState<{ income: number; expenses: number | null; profit: number | null } | null>(null);
  const to = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const from = to.slice(0, 8) + '01';
  useEffect(() => { void call<{ income: number; expenses: number | null; profit: number | null }>('shop_report', { p_shop: shopId, p_from: from, p_to: to }).then(setR).catch(() => {}); }, [shopId, from, to, tick]);
  return (
    <div className="grid gap-3">
      {r && r.profit != null && (
        <div className="kpi acc-net"><Icon name="chart" size={22} /><b className="num">{r.profit.toLocaleString('ar-EG')}</b>
          <span>{translate('صافي الشهر =')}{' '}{r.income.toLocaleString('ar-EG')}{' '}{translate('دخل −')}{' '}{(r.expenses ?? 0).toLocaleString('ar-EG')}{' '}{translate('مصاريف')}</span></div>
      )}
      <ExpensesPanel shopId={shopId} from={from} to={to} onChange={() => setTick((x) => x + 1)} />
    </div>
  );
}
