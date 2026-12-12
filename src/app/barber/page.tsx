'use client';
import { Loading, scrollMemory } from '@/components/ui';
import { uiLocale } from '@/lib/i18n';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { call, myProfile, sb, sbAvailable, type SignInWays } from '@/lib/sb';
import { loadBarberStart } from '@/lib/barber-startup';
import GmailGate, { PhoneGate } from '@/components/GmailGate';
import Icon from '@/components/Icon';
import { AccountDisclosure, AccountEnd, AccountRow, AccountSection, AccountSettings } from '@/components/AccountMenu';
import { useSession } from '@/lib/session';
import { formatPlanEgp, PLAN_COPY, styleName, svcList } from '@/lib/catalog';
import { launchOffer, PLAN_QUESTIONS, planLabel, staffText, ticketsText, type PublicPlan } from '@/lib/plans';
import type { PlanKey } from '@/lib/types';
import NotifyPrompt from '@/components/NotifyPrompt';
import { useDeskInfo, type DeskInfo } from '@/components/barber/ReceiptDesk';
import { shopUnsaved } from '@/components/barber/shop-unsaved';
import GuidedTour, { FirstHint, TOUR_STEPS, tourSeen } from '@/components/barber/GuidedTour';
import { useLive } from '@/lib/live';
import { usePoll } from '@/lib/poll';
import HoursEditor from '@/components/barber/HoursEditor';
import LinkWays from '@/components/LinkWays';
import HomeLogo from '@/components/HomeLogo';
import HeaderTools from '@/components/HeaderTools';
import Dashboard, { type DeskTile, type Go } from '@/components/barber/Dashboard';
import DeskSearch from '@/components/barber/DeskSearch';
import { can, roleAllows, type ShopAccess } from '@/lib/shop-roles';
import { bookedPrices, type Prefill } from '@/components/barber/pos-lib';
import Customize, { ReceiptHeader, ReceiptSettings, ReceiptNote, useCustom } from '@/components/barber/Customize';
import type { AccountSection as FinanceSection } from '@/components/barber/Accounts';
import { MANAGE_ON_WEB, useIosApp, useNative } from '@/lib/useNative';
import './barber.css';
import { onlyPhone } from '@/lib/format';
import { deskAllows, deskNav, deskStart, pinNav, type BarItem, type DeskSection } from '@/lib/desk-access';
import { canPreviewPromotion } from '@/lib/promotion-catalog';
import { usePrefs, useT } from '@/lib/prefs-context';
import dynamic from 'next/dynamic';
import { playTone } from '@/lib/sound';
import ShopPlace, { EMPTY_PLACE, placeReady, type Place } from '@/components/barber/ShopPlace';
import { ShopLogo, useShopLogo, useShopLogoUrl } from '@/components/barber/shop-logo';
import MoreList from '@/components/barber/MoreList';
import { orderMore } from '@/lib/more-order';
import type { SetupKey, SetupStatus } from '@/components/barber/shop-setup';
import { JOIN_RESULT, JOIN_STATUS, staffInviteInput, type JoinRequest, type JoinResult } from '@/components/barber/staff-join';
import ShopContact, { type ShopIdentity } from '@/components/barber/ShopContact';
import LocationNotice from '@/components/barber/LocationNotice';
import { fixInShopData, hiddenMessage } from '@/components/barber/shop-approval';
import { subBanner, subBannerText, type HomeStatus } from '@/components/barber/home-lib';
import ShopReview from '@/components/barber/ShopReview';
import HomeSummary from '@/components/barber/HomeSummary';
import { MyPay } from '@/components/barber/PaySlips';
import { bookingWhatsApp } from '@/lib/phone';
import BookingChat, { ARRIVAL, BookingChatSheet, RecentBookingChats, openBookingChat, useBookingChatBadges } from '@/components/BookingChat';
import { askConfirm, askText } from '@/components/Dialogs';
import { loyaltyGift, useLoyaltyText, type LoyaltyRule } from '@/components/LoyaltyCard';
import { resolveView } from '@/lib/desk-view';
import { DeskViewCtx } from '@/components/barber/DeskView';
import { loadMoneyMasked, saveMoneyMasked, setMoneyMasked } from '@/components/barber/money-mask';
import type { TicketStatus } from '@/lib/types';

// R29.1 desk sections that are not on the first screen load when they are opened.
const WalkIn = dynamic(() => import('@/components/barber/WalkIn'), { loading: () => <Loading inline /> });
const ShareShop = dynamic(() => import('@/components/barber/ShareShop'), { loading: () => <Loading inline /> });
const ReferralCard = dynamic(() => import('@/components/barber/ReferralCard'), { loading: () => <Loading inline /> });
const BarberGuide = dynamic(() => import('@/components/barber/BarberGuide'), { loading: () => <Loading inline /> });
const Subscribe = dynamic(() => import('@/components/barber/Subscribe'), { loading: () => <Loading inline /> });
const BarberProfileEditor = dynamic(() => import('@/components/barber/BarberProfileEditor'), { loading: () => <Loading inline /> });
const ChangePassword = dynamic(() => import('@/components/ChangePassword'), { loading: () => <Loading inline /> });
const LinkedAccounts = dynamic(() => import('@/components/LinkedAccounts'), { loading: () => <Loading inline /> });
// Refactor PR 9: the big desk tabs load when opened, not with the first screen.
const ShopEditor = dynamic(() => import('@/components/barber/ShopEditor'), { loading: () => <Loading inline /> });
const Accounts = dynamic(() => import('@/components/barber/Accounts'), { loading: () => <Loading inline /> });
const Reports = dynamic(() => import('@/components/barber/SalesReport'), { loading: () => <Loading inline /> });
const Invoices = dynamic(() => import('@/components/barber/Invoice').then((m) => m.Invoices), { loading: () => <Loading inline /> });
const Debts = dynamic(() => import('@/components/barber/Debts'), { loading: () => <Loading inline /> });
const SheetImport = dynamic(() => import('@/components/barber/SheetImport'), { loading: () => <Loading inline /> });
const ItemsManager = dynamic(() => import('@/components/barber/Catalog').then((m) => m.ItemsManager), { loading: () => <Loading inline /> });
const ServicesManager = dynamic(() => import('@/components/barber/Catalog').then((m) => m.ServicesManager), { loading: () => <Loading inline /> });
const ExportMyData = dynamic(() => import('@/components/MyDevices').then((m) => m.ExportMyData), { loading: () => <Loading inline /> });
const MyDevices = dynamic(() => import('@/components/MyDevices').then((m) => m.MyDevices), { loading: () => <Loading inline /> });
const PromotionCatalog = dynamic(() => import('@/components/barber/PromotionCatalog'), { loading: () => <Loading inline /> });
const MarketingCatalog = dynamic(() => import('@/components/barber/MarketingCatalog'), { loading: () => <Loading inline /> });
const FollowUs = dynamic(() => import('@/components/FollowUs'), { loading: () => <Loading inline /> });
const CheckIn = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.CheckIn), { loading: () => <Loading inline /> });
const OffersPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.OffersPanel), { loading: () => <Loading inline /> });
const QrPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.QrPanel), { loading: () => <Loading inline /> });
const ReferralPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.ReferralPanel), { loading: () => <Loading inline /> });
const ReviewsPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.ReviewsPanel), { loading: () => <Loading inline /> });
const TeamPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.TeamPanel), { loading: () => <Loading inline /> });
const ExpensesPanel = dynamic(() => import('@/components/barber/ShopTools').then((m) => m.ExpensesPanel), { loading: () => <Loading inline /> });
const RequestLog = dynamic(() => import('@/components/barber/RequestLog'), { loading: () => <Loading inline /> });
const Pos = dynamic(() => import('@/components/barber/Pos'), { loading: () => <Loading inline /> });
const Customers = dynamic(() => import('@/components/barber/Customers'), { loading: () => <Loading inline /> });
const AuditLog = dynamic(() => import('@/components/barber/AuditLog'), { loading: () => <Loading inline /> });
const Usage = dynamic(() => import('@/components/barber/Usage'), { loading: () => <Loading inline /> });
const SimpleStats = dynamic(() => import('@/components/barber/SimpleStats'), { loading: () => <Loading inline /> });
const ShopSetup = dynamic(() => import('@/components/barber/ShopSetup'), { loading: () => <Loading inline /> });
const LogoEditor = dynamic(() => import('@/components/barber/LogoEditor'), { loading: () => <Loading inline /> });

type MyShop = {
  id: string; slug: string; name: string; is_verified: boolean; is_open: boolean; owner: boolean; state: string;
  plan: PlanKey; tier: 1 | 2 | 3; mode: 'simple' | 'system'; plan_name: string; limit: number | null; used: number; auto_accept: boolean; home_service: boolean; home_radius_km: number;
  main_shop_id?: string | null;
};
type Req = { request_id: string; booking_no?: number | null; name: string; people: number; requested_at: string; scheduled_at: string | null; price: number; duration_min: number; members: { services: string[]; price: number; style?: string | null; note?: string | null }[]; no_shows: number; visits: number; free_visit?: boolean; proposed_at?: string | null };
type Accepted = { id: string; group_id: string | null; booking_no?: number | null; no: number | null; name: string; phone: string; services: string[]; price: number; status: TicketStatus; scheduled_at: string | null; style?: string | null; note?: string | null; free_visit?: boolean; arrival?: string | null; late_min?: number | null; can_chat?: boolean };
type State = {
  chairs: { id: string; position: number; barber: string; status: string; ends_at?: string | null; started_at?: string | null; customer?: string | null }[];
  queue: { id: string; no: number; start_min: number; name: string | null; services: string[] | null; checked_in: boolean | null; late_min?: number | null; arrival?: string | null; chat?: string | null }[];
};
const REASONS = ['المحل زحمة دلوقتي', 'زحمة، تعالى بعد ساعة', 'الحلاق مش موجود', 'هنقفل قريب'];
const svcName = (k: string[]) => svcList(k);
const dayTime = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
const time = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/**
 * The barber's screen on the real database. Sign in → register the shop and pick its tier →
 *  • الفئة التالتة (محل بسيط): requests on the phone like a ride app — accept, call the customer, close it.
 *  • الفئة التانية / الأولى (بسيستم): requests (or auto-accept), chairs and queue.
 * New requests ring and show a notification while this screen is open.
 */
export default function BarberPage() {
  const t = useT();
  const [shops, setShops] = useState<MyShop[] | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [startFailed, setStartFailed] = useState(false);
  const [gmail, setGmail] = useState(true);
  const [phoneOk, setPhoneOk] = useState(true);   // a barber account needs a phone number too
  // the shop or branch the desk opens: the last one picked on this device (R7.1, R20.1)
  const [pickId, setPickId] = useState<string | null>(() => { try { return localStorage.getItem(SHOP_KEY); } catch { return null; } });
  const pickShop = (id: string) => { setPickId(id); try { localStorage.setItem(SHOP_KEY, id); } catch { /* private mode */ } };
  const load = useCallback(async () => {
    if (!sbAvailable) { setSignedIn(false); return; }
    setStartFailed(false);
    try {
      const result = await loadBarberStart({
        readSession: async () => {
          const { data, error } = await sb().auth.getSession();
          if (error) throw error;
          return data.session;
        },
        readShops: () => call<MyShop[]>('my_shops'),
        readGmail: () => call<boolean>('my_has_gmail'),
        readWays: () => call<SignInWays>('my_sign_in_ways'),
      });
      setSignedIn(result.signedIn);
      if (!result.signedIn) { setShops(null); return; }
      setGmail(result.gmail);
      setPhoneOk(result.phoneOk);
      setShops(result.shops);
    } catch {
      setStartFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (startFailed && !shops?.length) return <Frame signedIn={signedIn === true}><div className="card grid gap-2" role="alert"><p>{t('مقدرناش نكمل دلوقتي. جرّب تاني.')}</p><button className="btn" type="button" onClick={() => void load()}>{t('حاول تاني')}</button></div></Frame>;
  if (signedIn === null || (signedIn && shops === null)) return <Frame signedIn={false}><div className="empty">{t('بنفتح...')}</div></Frame>;
  if (!signedIn) {
    return (
      <Frame signedIn={false}>
        <div className="card grid gap-3 text-center" style={{ maxWidth: 480, margin: '0 auto' }}>
          <span className="who-ico" style={{ justifySelf: 'center' }}><Icon name="scissors" size={40} /></span>
          <h1 className="h3">{t('حساب الحلاق')}</h1>
          <p className="muted">{t('اعمل حساب برقم موبايلك أو ادخل بحسابك، وبعدها سجّل محلك.')}</p>
          <Link className="btn lg" href="/login?as=barber">{t('اعمل حساب حلاق')}</Link>
          <Link className="btn ghost" href="/login?as=barber&mode=signin">{t('عندي حساب، ادخل')}</Link>
        </div>
      </Frame>
    );
  }
  if (!shops!.length && !gmail) return <Frame signedIn><GmailGate onDone={load} /></Frame>;
  if (!shops!.length && !phoneOk) return <Frame signedIn><PhoneGate onDone={load} /></Frame>;
  if (!shops!.length) return <Frame signedIn><JoinOrRegister onDone={load} /></Frame>;
  const shop = shops!.find((s) => s.id === pickId) ?? shops![0];
  return (
    <Frame signedIn inDesk>
      {shops!.length > 1 && <ShopSwitch shops={shops!} current={shop.id} onPick={pickShop} />}
      <Desk key={shop.id} shop={shop} reload={load} />
    </Frame>
  );
}

const SHOP_KEY = 'ehlaqly:desk-shop';

/** More than one shop (a Business owner's branches, or shops the account works in): which desk to open. */
function ShopSwitch({ shops, current, onPick }: { shops: MyShop[]; current: string; onPick: (id: string) => void }) {
  const t = useT();
  const mainName = (id: string | null | undefined) => shops.find((s) => s.id === id)?.name;
  return (
    <label className="field shop-switch">
      <span className="small muted">{t('المحل أو الفرع')}</span>
      <select className="input" value={current} onChange={(e) => onPick(e.target.value)}>
        {shops.map((s) => (
          <option key={s.id} value={s.id}>
            {s.main_shop_id ? t('فرع {name} · {main}', { name: s.name, main: mainName(s.main_shop_id) ?? '' }) : s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** inDesk: the shop desk, whose «المزيد» has sign-out; before a shop exists the header keeps «خروج». */
function Frame({ children, signedIn, inDesk = false }: { children: React.ReactNode; signedIn: boolean; inDesk?: boolean }) {
  const t = useT();
  return (
    <div className="dash">
      <header className="dash-top">
        <div className="dash-inner dash-head">
          <HomeLogo sub={t('حساب المحل')} />
          <span className="row">{signedIn && <HeaderTools />}{signedIn && !inDesk && <button className="btn sm ghost" onClick={() => sb().auth.signOut().then(() => location.assign('/login'))}>{t('خروج')}</button>}</span>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="dash-inner dash-body">{children}</main>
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
  const t = useT();
  const own = usePublicPlans(!loaded);
  const { plans, failed } = loaded ?? own;
  const native = useNative();
  const ios = useIosApp();
  if (!plans) return <div className="empty small" aria-busy={!failed}>{failed ? t('مقدرناش نجيب الباقات. جرّب تاني.') : t('بنجيب الباقات...')}</div>;
  return (
    <div className="tier-pick">
      {/* the free trial picks among the plans in the public offer (not System, which is bought) */}
      {[...plans].filter((p) => p.public_offer !== false && !p.signup_hidden).reverse().map((p) => (
        <button type="button" key={p.key} className={`tier-card${value === p.key ? ' on' : ''}`} onClick={() => onPick(p.key)} aria-pressed={value === p.key}>
          <span className="tier-no row" style={{ gap: 6 }}>{p.icon && <Icon name={p.icon} size={16} />}{planLabel(p)}</span>
          <b>{t(p.name)}</b>
          {ios === false && !native && <span className="tier-price num">{formatPlanEgp(p.month.egp)} <span className="muted small">{t('في الشهر')}</span></span>}
          {ios === false && !native && launchOffer(p) && <span className="pill ok" style={{ justifySelf: 'start' }}>{launchOffer(p)}</span>}
          <span className="small">{ticketsText(p)}</span>
          {staffText(p) && <span className="small">{staffText(p)}</span>}
          <span className="muted small">{p.description ? t(p.description) : PLAN_COPY[p.key]?.blurb}</span>
        </button>
      ))}
    </div>
  );
}

const REGISTER_EMPTY = { shop: '', name: '', phone: '' };

/**
 * Quick sign-up (R9.6) in 3 steps (Ehlaqly 2.0): 1 the shop and the person, 2 the place (the shop
 * opens here), 3 the plan for the free period, picked by a question. The shop name and area stay in
 * the current tab. The rest (photos, services, hours, team) is finished later from the desk checklist.
 */
function RegisterShop({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [f, setF] = useState(REGISTER_EMPTY);
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [place, setPlace] = useState<Place>(EMPTY_PLACE);
  const [far, setFar] = useState<string | null>(null);   // #304: the pin is outside the governorate; the barber confirms
  const [created, setCreated] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanKey | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);

  useEffect(() => {
    let active = true;
    void sb().auth.getSession().then(({ data }) => {
      if (!active || !data.session) return;
      const key = `ehlaqly:register-shop:${data.session.user.id}`;
      try {
        localStorage.removeItem('ehlaqly:draft:register-shop');
        localStorage.removeItem('ehlaqly:draft:register-shop-point');
        // Location 2.0: the whole draft (shop, step, governorate, city, address, pin) survives a reload in this tab
        const draft = JSON.parse(sessionStorage.getItem(key) ?? '{}') as { shop?: string; address?: string; step?: number; place?: Partial<Place> } | null;
        setF((cur) => ({ ...cur, shop: cur.shop || (typeof draft?.shop === 'string' ? draft.shop.slice(0, 80) : '') }));
        if (typeof draft?.address === 'string') setPlace((cur) => ({ ...cur, address: cur.address || draft.address!.slice(0, 200) }));
        const dp = draft?.place;
        if (dp && typeof dp === 'object') setPlace((cur) => ({ ...cur,
          governorate: typeof dp.governorate === 'string' ? dp.governorate : cur.governorate,
          city: typeof dp.city === 'number' ? dp.city : cur.city,
          point: dp.point && Number.isFinite(dp.point.lat) && Number.isFinite(dp.point.lng) ? { lat: dp.point.lat, lng: dp.point.lng } : cur.point,
          source: dp.source === 'gps' || dp.source === 'map' ? dp.source : cur.source,
          accuracy: typeof dp.accuracy === 'number' ? dp.accuracy : cur.accuracy }));
        if (draft?.step === 2 && typeof draft.shop === 'string' && draft.shop.trim().length >= 2) setStep(2);
      } catch { /* storage unavailable */ }
      setDraftKey(key);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!draftKey) return;
    try {
      if (f.shop || place.address || place.city) sessionStorage.setItem(draftKey, JSON.stringify({ shop: f.shop, address: place.address, step,
        place: { governorate: place.governorate, city: place.city, point: place.point, source: place.source, accuracy: place.accuracy } }));
      else sessionStorage.removeItem(draftKey);
    } catch { /* storage unavailable */ }
  }, [draftKey, f.shop, place, step]);

  useEffect(() => {
    let active = true;
    void myProfile().then((p) => {
      if (active && p) setF((cur) => ({ ...cur, name: cur.name || p.full_name, phone: cur.phone || p.phone || '' }));
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const set = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = key === 'phone' ? onlyPhone(e.target.value) : e.target.value;
    setF((cur) => ({ ...cur, [key]: value }));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!place.city) return setErr(t('اختار المحافظة والمدينة.'));
    if (place.address.trim().length < 3) return setErr(t('اكتب عنوان المحل بالتفصيل.'));
    if (!place.point || !place.source) return setErr(t('حط الـ pin على مكان محلك بالظبط.'));
    const point = place.point;
    setBusy(true);
    try {
      // #304: the pin is checked before the shop exists; outside the governorate needs the barber's OK
      const issue = await call<string | null>('place_issue', { p_city: place.city, p_lat: point.lat, p_lng: point.lng });
      if (issue === 'default') { setBusy(false); return setErr(t('حط الـ pin على مكان محلك بالظبط.')); }
      if (issue === 'outside_egypt') { setBusy(false); return setErr(t('مكان المحل لازم يكون جوه مصر.')); }
      if (issue === 'far' && far === null) { setBusy(false); return setFar(t('الـ pin مش في المحافظة اللي اخترتها. اتأكد إنه على محلك.')); }
      // Location 2.0: the shop and its checked place in one step; the server checks the pin again (no default point,
      // inside the governorate, a far pin only with the barber's OK → the team reviews it before customers see it)
      const id = (await call<{ shop: string; status: string }>('register_shop', {
        p_name: f.name.trim(), p_phone: f.phone, p_shop_name: f.shop.trim(), p_city: place.city, p_address: place.address.trim(),
        p_lat: point.lat, p_lng: point.lng, p_source: place.source, p_accuracy: place.accuracy, p_confirm_far: issue === 'far',
      })).shop;
      try { if (draftKey) sessionStorage.removeItem(draftKey); } catch { /* storage unavailable */ }
      setCreated(id);
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const choose = async (key: PlanKey) => {
    if (!created) return;
    setPlan(key); setBusy(true); setErr(null);
    try { await call('shop_choose_tier', { p_shop: created, p_plan: key }); onDone(); }
    catch (e) { setErr((e as Error).message); setPlan(null); }
    finally { setBusy(false); }
  };
  const next = (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (f.shop.trim().length < 2) return setErr(t('اكتب اسم المحل.'));
    if (f.name.trim().length < 2) return setErr(t('اكتب اسمك.'));
    if (!f.phone) return setErr(t('اكتب رقم التواصل.'));
    setStep(2);
  };
  const steps = [t('بيانات المحل'), t('مكان المحل'), t('اختيار الباقة')];
  const at = created ? 3 : step;
  const progress = (
    <div className="grid gap-1">
      <div className="onb-progress" aria-hidden="true">{steps.map((_, i) => <i key={i} className={i < at ? 'on' : undefined} />)}</div>
      <span className="small muted" role="status">{t('خطوة {v0} من 3: {v1}', { v0: at, v1: steps[at - 1] })}</span>
    </div>
  );

  // step 3: the plan, picked by a question; can be changed later from «الاشتراك»
  if (created) return (
    <section className="card grid gap-3 reg-shop" style={{ maxWidth: 760 }}>
      {progress}
      <h1 className="h3">{t('محلك اتفتح. اختار باقتك')}</h1>
      <PlanByQuestion busy={busy} chosen={plan} onChoose={(k) => void choose(k)} onLater={onDone} />
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );

  // step 2: where the shop is; opening the shop happens here
  if (step === 2) return (
    <form className="card grid gap-3 reg-shop" onSubmit={submit} style={{ maxWidth: 640 }}>
      {progress}
      <h1 className="h3">{t('محلك فين؟')}</h1>
      <ShopPlace value={place} permission="shop" onChange={(p) => { setPlace(p); setFar(null); setErr(null); }} />
      {far && <p className="note warn" role="alert"><Icon name="alert" size={18} /><span>{far} {t('لو متأكد دوس «افتح محلك» تاني.')}</span></p>}
      {err && <p className="err" role="alert">{t(err)}</p>}
      <div className="actions two">
        <button className="btn lg" disabled={busy || !placeReady(place)}>{t(busy ? 'بنفتح محلك...' : 'افتح محلك')}</button>
        <button type="button" className="btn ghost lg" disabled={busy} onClick={() => { setErr(null); setStep(1); }}>{t('رجوع')}</button>
      </div>
    </form>
  );

  // step 1: the shop and the person
  return (
    <form className="card grid gap-3 reg-shop" onSubmit={next} style={{ maxWidth: 640 }}>
      {progress}
      <h1 className="h3">{t('افتح محلك على احلقلي')}</h1>
      <p className="muted small">{t('3 خطوات بس. الصور والخدمات والمواعيد تكمّلها بعدين من لوحة المحل.')}</p>
      <label className="field">{t('اسم المحل')}<input className="input" required maxLength={80} value={f.shop} onChange={set('shop')} /></label>
      <label className="field">{t('اسم الحلاق')}<input className="input" autoComplete="name" required maxLength={60} value={f.name} onChange={set('name')} /></label>
      <label className="field">{t('رقم التواصل')}<input className="input num" dir="ltr" type="tel" autoComplete="tel" required value={f.phone} onChange={set('phone')} /></label>
      {err && <p className="err" role="alert">{t(err)}</p>}
      <button className="btn lg">{t('التالي')}</button>
    </form>
  );
}

/** The four questions of the 2.0 plan, each pointing at one plan (the plan key never changes). */

/**
 * «اختيار الباقة بالسؤال» (Ehlaqly 2.0): the barber answers what they need and sees the plan that fits,
 * with its price and limits from the `plans` table. System is bought, never on the free trial.
 */
function PlanByQuestion({ busy, chosen, onChoose, onLater }: { busy: boolean; chosen: PlanKey | null; onChoose: (k: PlanKey) => void; onLater: () => void }) {
  const t = useT();
  const loaded = usePublicPlans();
  const native = useNative();
  const ios = useIosApp();
  const [pick, setPick] = useState<PlanKey | null>(null);
  const [all, setAll] = useState(false);
  const p = loaded.plans?.find((x) => x.key === pick) ?? null;
  const trial = p ? p.public_offer !== false : false;
  return (
    <div className="grid gap-3">
      <p className="muted small" style={{ margin: 0 }}>{t('إيه اللي محتاجه أكتر؟')}</p>
      <div className="plan-q" role="radiogroup" aria-label={t('إيه اللي محتاجه أكتر؟')}>
        {PLAN_QUESTIONS.map((x) => (
          <button type="button" key={x.k} role="radio" aria-checked={pick === x.k} className={`plan-q-opt${pick === x.k ? ' on' : ''}`} onClick={() => { setPick(x.k); setAll(false); }}>
            <b>{t(x.q)}</b><span className="muted small">{t(x.s)}</span>
          </button>
        ))}
      </div>
      {pick && !loaded.plans && <div className="empty small" aria-busy={!loaded.failed}>{loaded.failed ? t('مقدرناش نجيب الباقات. جرّب تاني.') : t('بنجيب الباقات...')}</div>}
      {p && (
        <div className="card grid gap-2 plan-fit">
          <span className="small muted">{t('الباقة المناسبة ليك')}</span>
          <b className="row" style={{ gap: 6 }}>{p.icon && <Icon name={p.icon} size={18} />}{t(p.name)}</b>
          {ios === false && !native && <span className="tier-price num">{formatPlanEgp(p.month.egp)} <span className="muted small">{t('في الشهر')}</span></span>}
          {trial && ios === false && !native && launchOffer(p) && <span className="pill ok" style={{ justifySelf: 'start' }}>{launchOffer(p)}</span>}
          <span className="small">{ticketsText(p)}</span>
          {staffText(p) && <span className="small">{staffText(p)}</span>}
          {trial
            ? <button type="button" className="btn lg" disabled={busy} onClick={() => onChoose(p.key)}>{t(busy && chosen === p.key ? 'لحظة...' : 'ابدأ بالباقة دي')}</button>
            : <p className="note small" style={{ margin: 0 }}><Icon name="info" size={18} /><span>{t('الباقة دي مش ضمن الفترة المجانية. تقدر تشتركها من «الاشتراك» في لوحة المحل.')}</span></p>}
        </div>
      )}
      <button type="button" className="link-btn small" aria-expanded={all} onClick={() => setAll(!all)}>{t('شوف كل الباقات')}</button>
      {all && <TierPick value={chosen ?? pick ?? 'start'} onPick={onChoose} loaded={loaded} />}
      <button type="button" className="btn ghost" disabled={busy} onClick={onLater}>{t('بعدين')}</button>
    </div>
  );
}

/** Rings, vibrates and shows a system notification when new requests arrive (while the screen is open). */
function useNewRequestAlert(ids: string[]) {
  const seen = useRef<Set<string> | null>(null);
  const { prefs } = usePrefs();
  const opts = useRef(prefs);
  opts.current = prefs;
  useEffect(() => {
    const fresh = seen.current ? ids.filter((x) => !seen.current!.has(x)) : [];
    seen.current = new Set(ids);
    document.title = ids.length ? `(${ids.length}) طلبات · احلقلي` : 'احلقلي';
    if (!fresh.length) return;
    // «الإعدادات» → sound on / off, its tone, and vibration (master plan R8.8)
    if (opts.current.sound) playTone(opts.current.tone);
    if (opts.current.vibrate) navigator.vibrate?.([200, 100, 200]);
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
      await load(); return true;
    } catch (e) { setMsg((e as Error).message); return false; }
  };
  return { reqs, accepted, st, msg, setMsg, act, load };
}
type Act = ReturnType<typeof useDesk>['act'];

function ArrivalServices({ ticketId, services, act }: { ticketId: string; services: DeskInfo['services']; act: Act }) {
  const t = useT();
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const available = services.filter((service) => service.offered && service.price > 0 && service.duration_min > 0);
  if (!available.length) return null;

  const save = async () => {
    setSaving(true);
    try {
      await act('shop_choose_arrival_services', { p_ticket: ticketId, p_services: selected }, t('تم حفظ الخدمات'));
    } finally {
      setSaving(false);
    }
  };
  return <details>
    <summary>{t('حدد الخدمات عند الوصول')}</summary>
    <div className="grid gap-2">
      {available.map((service) => (
        <label className="row" key={service.key}>
          <input type="checkbox" checked={selected.includes(service.key)} disabled={saving} onChange={(event) => {
            const checked = event.target.checked;
            setSelected((current) => checked ? [...current, service.key] : current.filter((key) => key !== service.key));
          }} />
          {t(service.name)} · {service.price} {t('جنيه')}
        </label>
      ))}
      <button type="button" className="btn sm" disabled={saving || !selected.length} onClick={() => void save()}>{t('حفظ الخدمات')}</button>
    </div>
  </details>;
}

/** Who is this customer: new, a regular, or someone who booked before and didn't come. */
function History({ r }: { r: Req }) {
  const t = useT();
  if (r.no_shows > 0) return <span className="pill warn"><Icon name="alert" size={14} />{t('مجاش')} {r.no_shows.toLocaleString(uiLocale())} {t('مرة قبل كده')}</span>;
  if (r.visits > 0) return <span className="pill ok"><Icon name="heart" size={14} />{t('جالك')} {r.visits.toLocaleString(uiLocale())} {t('مرة')}</span>;
  return <span className="pill app">{t('زبون جديد')}</span>;
}

function RequestCard({ r, act, big, shopId }: { r: Req; act: Act; big?: boolean; shopId: string }) {
  const t = useT();
  const [rejecting, setRejecting] = useState(false);
  const [proposing, setProposing] = useState(false);
  return (
    <div className={`card grid gap-2 req-card${big ? ' big' : ''}`}>
      <div className="between"><b style={{ fontSize: big ? 20 : 17 }}>{t(r.name)}{r.people > 1 ? t(' · {people} أفراد', { people: r.people }) : ''}</b><span className="num" style={{ fontSize: big ? 20 : 16 }}>{r.price} {t('جنيه')}</span></div>
      {r.booking_no != null && <span className="small">{t('رقم الحجز')} <strong className="num">{r.booking_no.toLocaleString(uiLocale())}</strong></span>}
      <div className="row flex-wrap"><History r={r} />
        {r.scheduled_at ? <span className="appt"><Icon name="clock" size={16} />{t('ميعاد:')} {dayTime(r.scheduled_at)}</span> : <span className="appt now"><Icon name="walk" size={16} />{t('جاي دلوقتي')}</span>}
        <span className="pill"><Icon name="users" size={14} />{t('عدد الأشخاص: {v0}', { v0: r.people.toLocaleString(uiLocale()) })}</span></div>
      {r.free_visit && <span className="pill warn"><Icon name="gift" size={14} />{t('هدية الولاء في الزيارة دي')}</span>}
      {r.members.map((m, i) => (
        <span key={i} className="small">{r.people > 1 ? t('الفرد {v0}: ', { v0: i + 1 }) : ''}{svcName(m.services)}
          {m.style && <> · <b className="style-tag">{styleName(m.style)}</b></>}{m.note && <span className="muted"> · «{t(m.note)}»</span>}</span>
      ))}
      {r.proposed_at
        ? <span className="note warn small"><Icon name="clock" size={16} />{t('اقترحت')} {dayTime(r.proposed_at)}{t(': مستنيين رد الزبون (لحد 30 دقيقة).')}</span>
        : <span className="muted small">{t('الطلب من')} {time(r.requested_at)} {t('· لو ما ردتش خلال 10 دقايق بيتلغي')}</span>}
      <span className="muted small">{t('الرسايل مع الزبون بتتفتح أول ما تقبل الحجز.')}</span>
      {proposing ? (
        <ProposeTime shopId={shopId} minutes={Math.max(30, Math.round(r.duration_min / Math.max(1, r.people)))} onCancel={() => setProposing(false)}
          onPick={async (at) => { if (await act('shop_propose_time', { p_request: r.request_id, p_at: at }, t('اتبعت الميعاد للزبون.'))) setProposing(false); }} />
      ) : rejecting ? (
        <div className="grid gap-2">
          <div className="chips">{REASONS.map((x) => <button key={x} className="chip" onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: false, p_reason: x }, t('اترفض الطلب.'))}>{x}</button>)}</div>
          <button className="btn sm ghost" onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: false, p_reason: '' }, t('اترفض الطلب.'))}>{t('ارفض من غير سبب')}</button>
          <button className="btn sm ghost danger" onClick={async () => {
            if (await askConfirm(t('ترفض {name} وتمنعه يحجز عندك تاني على احلقلي؟ تقدر ترجّعه من «سجل الطلبات».', { name: r.name }), { ok: t('ارفض وامنعه') }))
              await act('shop_block_request', { p_request: r.request_id }, t('اترفض، ومش هيقدر يحجز عندك تاني.'));
          }}><Icon name="lock" size={16} />{t('ارفض وامنعه يحجز عندك')}</button>
          <button className="btn sm ghost" onClick={() => { setRejecting(false); setProposing(true); }}><Icon name="clock" size={16} />{t('اقترح ميعاد تاني بدل الرفض')}</button>
          <button className="btn sm ghost" onClick={() => setRejecting(false)}>{t('رجوع')}</button>
        </div>
      ) : (
        <div className="actions two">
          <button className={`btn big-ok${big ? ' xl' : ''}`} onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: true }, t('اتقبل الطلب'))}><Icon name="check" size={24} />{t('اقبل')}</button>
          <button className={`btn big-no${big ? ' xl' : ''}`} onClick={() => setRejecting(true)}><Icon name="x" size={24} />{t('ارفض')}</button>
          {!r.proposed_at && <button className="btn ghost req-propose" onClick={() => setProposing(true)}><Icon name="clock" size={20} />{t('اقترح موعد آخر')}</button>}
        </div>
      )}
    </div>
  );
}

/** «اقترح ميعاد تاني»: the shop's free slots for the next 7 days; the customer has to agree (master plan R10.9). */
function ProposeTime({ shopId, minutes, onPick, onCancel }: { shopId: string; minutes: number; onPick: (at: string) => void; onCancel: () => void }) {
  const t = useT();
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 86400000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }));
  const [day, setDay] = useState(days[0]);
  const [slots, setSlots] = useState<{ at: string }[] | null>(null);
  useEffect(() => {
    setSlots(null);
    void call<{ at: string }[]>('shop_slots', { p_shop: shopId, p_day: day, p_minutes: minutes }).then(setSlots).catch(() => setSlots([]));
  }, [shopId, day, minutes]);
  return (
    <div className="grid gap-2">
      <b className="small">{t('اختار ميعاد تبعته للزبون')}</b>
      <div className="chips">{days.map((d) => (
        <button key={d} className={`chip${d === day ? ' on' : ''}`} onClick={() => setDay(d)}>
          {new Date(d + 'T12:00:00').toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric' })}</button>))}</div>
      {slots === null ? <span className="muted small">{t('لحظة...')}</span> : !slots.length ? <span className="muted small">{t('مفيش مواعيد فاضية اليوم ده.')}</span> : (
        <div className="chips">{slots.slice(0, 24).map((s) => <button key={s.at} className="chip" onClick={() => onPick(s.at)}>{time(s.at)}</button>)}</div>
      )}
      <button className="btn sm ghost" onClick={onCancel}>{t('رجوع')}</button>
    </div>
  );
}

type OpenItems = { requests: number; waiting: number; serving: number; appointments: number; open_shift: boolean };

/** Close and open with the working hours (R11.8); the owner can still switch by hand at any time. */
function AutoCloseSetting({ shop, act }: { shop: MyShop; act: Act }) {
  const t = useT();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    void sb().from('shops').select('auto_close').eq('id', shop.id).maybeSingle()
      .then(({ data }) => setOn(Boolean((data as { auto_close?: boolean } | null)?.auto_close)));
  }, [shop.id]);
  if (on === null) return null;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="clock" size={22} />{t('القفل التلقائي')}</h2>
      <label className="opt-row"><input type="checkbox" checked={on} disabled={!shop.owner} onChange={async (e) => {
        const v = e.target.checked;
        if (await act('shop_auto_close_set', { p_shop: shop.id, p_on: v }, v ? t('المحل هيقفل ويفتح مع مواعيد الشغل.') : t('القفل والفتح بإيدك بس.'))) setOn(v);
      }} />
        <span><b>{t('اقفل وافتح مع مواعيد الشغل')}</b><span className="muted small">{t('الطلبات بتقفل لوحدها مع آخر الوقت وبتفتح مع أوله. تقدر تفتح أو تقفل بإيدك في أي وقت.')}</span></span></label>
    </section>
  );
}

/** Big on/off switch: is the shop taking requests now. */
function OpenSwitch({ shop, act }: { shop: MyShop; act: Act }) {
  const t = useT();
  const [open, setOpen] = useState(shop.is_open);
  if (!shop.owner || !shop.is_verified) return null;
  return (
    <button className={`open-switch${open ? ' on' : ''}`} role="switch" aria-checked={open}
      onClick={async () => {
        if (open) {   // R11.8: say what is still open before closing
          const i = await call<OpenItems>('shop_open_items', { p_shop: shop.id }).catch(() => null);
          if (i && (i.requests + i.waiting + i.serving + i.appointments > 0 || i.open_shift)
            && !(await askConfirm(t('لسه فيه {r} طلب، {w} في الدور، {s} بيحلق، {a} ميعاد النهارده{shift}. القفل بيوقف الطلبات الجديدة بس، والدور الحالي مكمّل. تقفل؟',
              { r: i.requests, w: i.waiting, s: i.serving, a: i.appointments, shift: i.open_shift ? t('، والوردية لسه مفتوحة') : '' }), { ok: t('اقفل') }))) return;
        }
        if (await act('shop_update', { p_shop: shop.id, p_is_open: !open }, open ? t('المحل اتقفل للطلبات.') : t('المحل مفتوح للطلبات.'))) setOpen(!open);
      }}>
      <span className="knob" /><span>{open ? t('مفتوح') : t('مقفول')}</span>
    </button>
  );
}

/** Minutes from now to midnight in Cairo (at least 1). */
function minutesToMidnight(): number {
  const c = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
  return Math.max(1, Math.min(1440, 24 * 60 - (c.getHours() * 60 + c.getMinutes())));
}

/**
 * Pause app bookings without closing the shop (Ehlaqly 2.0 decision 34): the queue, walk-ins, the desk's own
 * bookings and every booking already made carry on; only new bookings from customers on احلقلي wait.
 */
function PauseBookings({ shop, act }: { shop: MyShop; act: Act }) {
  const t = useT();
  const [until, setUntil] = useState<string | null | undefined>(undefined);
  const [pick, setPick] = useState(false);
  useEffect(() => {
    sb().from('shops').select('bookings_paused_until').eq('id', shop.id).maybeSingle()
      .then(({ data }) => setUntil((data as { bookings_paused_until: string | null } | null)?.bookings_paused_until ?? null), () => setUntil(null));
  }, [shop.id]);
  if (!shop.owner || !shop.is_verified || until === undefined) return null;
  const paused = until !== null && (until === 'infinity' || new Date(until).getTime() > Date.now());
  const set = async (minutes: number) => {
    const ok = await act('shop_bookings_pause', { p_shop: shop.id, p_minutes: minutes },
      minutes === 0 ? t('الحجز من احلقلي رجع.') : t('الحجز من احلقلي واقف. المحل لسه مفتوح والدور مكمّل.'));
    if (ok) {
      setPick(false);
      setUntil(minutes === 0 ? null : minutes === -1 ? 'infinity' : new Date(Date.now() + minutes * 60000).toISOString());
    }
  };
  if (paused) {
    const end = until === 'infinity' ? t('لحد ما ترجّعه') : t('لحد {v0}', { v0: new Date(until!).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) });
    return (
      <div className="note warn between" role="status">
        <span><Icon name="clock" size={18} /> {t('الحجز من احلقلي واقف')} · {end}</span>
        <button type="button" className="btn sm" style={{ width: 'auto' }} onClick={() => void set(0)}>{t('رجّع الحجز')}</button>
      </div>
    );
  }
  return pick ? (
    <div className="grid gap-1">
      <span className="small muted">{t('وقّف الحجز من احلقلي لمدة:')}</span>
      <div className="chips">
        <button type="button" className="chip" onClick={() => void set(60)}>{t('ساعة')}</button>
        <button type="button" className="chip" onClick={() => void set(180)}>{t('3 ساعات')}</button>
        <button type="button" className="chip" onClick={() => void set(minutesToMidnight())}>{t('لآخر النهارده')}</button>
        <button type="button" className="chip" onClick={() => void set(-1)}>{t('لحد ما أرجّعه')}</button>
        <button type="button" className="chip" onClick={() => setPick(false)}>{t('إلغاء')}</button>
      </div>
    </div>
  ) : (
    <button type="button" className="btn sm ghost" style={{ width: 'auto', justifySelf: 'start' }} onClick={() => setPick(true)}>
      <Icon name="clock" size={18} />{t('وقّف الحجز من احلقلي شوية')}
    </button>
  );
}

/** «صباح الخير يا (الاسم)» / «مساء الخير يا (الاسم)» by the hour in Cairo (Ehlaqly 2.0 barber home). */
function useHello() {
  const t = useT();
  const [first, setFirst] = useState<string | null>(null);
  useEffect(() => { void myProfile().then((p) => setFirst((p?.full_name || '').trim().split(/\s+/)[0] || null)).catch(() => {}); }, []);
  if (!first) return null;
  const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo', hour: 'numeric', hourCycle: 'h23' }));
  return hour >= 4 && hour < 12 ? t('صباح الخير يا {v0}', { v0: first }) : t('مساء الخير يا {v0}', { v0: first });
}

function ShopHead({ shop, act, onPlan, identity, home, onEdit, onReview }: { shop: MyShop; act: Act; onPlan: () => void; identity: ShopIdentity | null; home: HomeStatus | null; onEdit: () => void; onReview: () => void }) {
  const native = useNative();
  const ios = useIosApp();
  const t = useT();
  const logo = useShopLogoUrl();
  const banner = shop.owner ? subBanner(home?.sub ?? null) : null;
  const reasons = home?.hidden_reasons ?? [];
  // held or refused by the team with a reason: the owner sees it and sends the shop back (R9.12)
  const review = !shop.is_verified && shop.owner && !!identity?.status;
  const hello = useHello();
  return (
    <div className="desk-head">
      {hello && <p className="desk-hello">{hello}</p>}
      <div className="between">
        <div className="row">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo && <img src={logo} alt={t('لوجو المحل')} className="shop-logo" />}
          <div className="grid">
          <h1 className="h3">{t(shop.name)}</h1>
          <span className="small muted">{shop.plan_name}{shop.state === 'trial' ? ' · ' + t('الشهر المجاني') : ''}</span>
          </div>
        </div>
        {shop.is_verified && <OpenSwitch shop={shop} act={act} />}
      </div>
      <PauseBookings shop={shop} act={act} />
      <Usage used={shop.used} limit={shop.limit} owner={shop.owner} onPlan={onPlan} />
      {review && <ShopReview shop={shop.id} identity={identity!} onEdit={onEdit} onSent={onReview} />}
      {/* why customers can't find the shop, each reason on its own line; the subscription is only one of them (R7.9) */}
      {!review && home && !home.visible && (
        <div className="note warn" role="status"><Icon name="eyeOff" size={18} />
          <span className="grid gap-1"><b>{t('المحل مش ظاهر للزباين دلوقتي:')}</b>
            {reasons.map((r) => <span key={r}>• {t(hiddenMessage(r))}</span>)}</span>
          {shop.owner && reasons.some(fixInShopData) && <button type="button" className="link-btn" onClick={onEdit}>{t('بيانات المحل')}</button>}
        </div>
      )}
      {/* a small banner 7 / 3 / 1 days before the plan or the free month ends (R7.8) */}
      {banner && (
        <div className={`note sub-banner ${banner.level}`} role="status"><Icon name={banner.level === 'soon' ? 'clock' : 'alert'} size={18} />
          <span>{t(...subBannerText(banner))}</span>
          {ios === false && !native && <button type="button" className="link-btn" onClick={onPlan}>{t('جدّد')}</button>}
        </div>
      )}
      {shop.owner && shop.state !== 'active' && <button className="btn" onClick={onPlan}><Icon name="gift" size={20} />{t(ios !== false || native ? 'الباقة' : shop.state === 'trial' ? 'اشترك (الشهر المجاني شغّال)' : 'اشترك')}</button>}
    </div>
  );
}

type Tab = 'dash' | 'more' | 'stats' | 'log' | Go;
/** acc_settings_get: what the desk needs from «إعدادات الحسابات» and the receipt settings. */
type AccSettings = { tax_pct: number; service_pct: number; receipt_header: string; receipt_address: string; receipt_footer: string;
  paper: '58' | '80' | 'a4'; free_hand: boolean; max_discount_pct: number; closed_until: string | null };
const MORE: { k: Go | 'stats' | 'log'; label: string; icon: string }[] = [
  { k: 'queue', label: 'الدور', icon: 'chair' },
  { k: 'stats', label: 'الأرقام', icon: 'chart' },
  { k: 'accounts', label: 'الحسابات', icon: 'wallet' },
  { k: 'report', label: 'التقارير', icon: 'chart' },
  { k: 'invoices', label: 'الفواتير', icon: 'ticket' },
  { k: 'customers', label: 'الزباين', icon: 'users' },
  { k: 'services', label: 'الخدمات', icon: 'scissors' },
  { k: 'products', label: 'المنتجات', icon: 'store' },
  { k: 'drinks', label: 'المشروبات', icon: 'drop' },
  { k: 'custom', label: 'تخصيص', icon: 'sliders' },
  { k: 'shop', label: 'إعدادات المحل', icon: 'gear' },
];

/** Bottom tabs on mobile and a searchable sidebar on desktop (master plan §6). */
function DeskNav({ tab, setTab, items, badge, sections, favorites, sub, section, setSection }: {
  tab: Tab; setTab: (t: Tab) => void; items: BarItem[]; badge: number; sections: BarItem[]; favorites: BarItem[];
  sub: string[][]; section: string; setSection: (k: string) => void;
}) {
  const t = useT();
  const on = (k: string) => tab === k || (k === 'more' && sections.some((m) => m.k === tab) && !items.some((i) => i.k === tab));
  const side = sections.filter(section => !favorites.some(favorite => favorite.k === section.k));
  const shortcut = (m: BarItem) => (
    <button key={m.k} className={`side-only${tab === m.k ? ' on' : ''}`} onClick={() => setTab(m.k as Tab)} aria-current={tab === m.k ? 'page' : undefined}>
      <span className="ico"><Icon name={m.icon} size={20} /></span><span>{t(m.label)}</span>
    </button>
  );
  return (
    <nav className={`desk-nav${items.length === 3 ? ' three' : ''}`} aria-label={t('أقسام المحل')}>
      {items.map((i) => (
        <button key={i.k} className={`${on(i.k) ? 'on' : ''}${i.k === 'pos' ? ' main' : ''}${i.k === 'more' ? ' more-btn' : ''}`} onClick={() => setTab(i.k as Tab)}
          aria-current={on(i.k) ? 'page' : undefined} aria-label={i.k === 'requests' && badge > 0 ? t('{label}، {n} طلب جديد', { label: t(i.label), n: badge }) : t(i.label)}>
          <span className="ico"><Icon name={i.icon} size={i.k === 'pos' ? 28 : 24} />{i.k === 'requests' && badge > 0 && <span className="badge num" aria-hidden>{badge}</span>}</span>
          <span>{t(i.label)}</span>
        </button>
      ))}
      <button className={`side-only${tab === 'more' ? ' on' : ''}`} onClick={() => setTab('more')} aria-current={tab === 'more' ? 'page' : undefined}>
        <span className="ico"><Icon name="search" size={20} /></span>{t('دوّر في المحل')}
      </button>
      {favorites.length > 0 && <span className="side-only side-h">{t('المفضلة')}</span>}
      {favorites.map(shortcut)}
      {side.length > 0 && <span className="side-only side-h">{t('كل الأقسام')}</span>}
      {side.map(shortcut)}
      {sub.length > 0 && <span className="side-only side-h">{t('إعدادات المحل')}</span>}
      {sub.map(([k, l, i]) => (
        <button key={`sub-${k}`} className={`side-only side-sub${section === k ? ' on' : ''}`} onClick={() => setSection(k)} aria-current={section === k ? 'page' : undefined}>
          <span className="ico"><Icon name={i} size={18} /></span><span>{t(l)}</span>
        </button>
      ))}
    </nav>
  );
}

/**
 * The shop's desk, by tier. «محل بسيط»: الطلبات · الأرقام · ملفي. The system tiers:
 *  الرئيسية (today's numbers, what's next, every section) · الطلبات (accept / reject, call, close)
 *  بيع (the POS: services, products, drinks → invoice) · الدور (system tiers)
 *  المزيد: reports, invoices, customers, services, products, drinks and the shop settings.
 */
/** One tap hides or shows the money totals on this device (Ehlaqly 2.0 decision 41). */
function useMoneyMask() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const v = loadMoneyMasked();
    setMoneyMasked(v); setHidden(v);
    return () => setMoneyMasked(false);   // the customer pages never hide amounts
  }, []);
  const toggle = () => { const v = !hidden; setMoneyMasked(v); saveMoneyMasked(v); setHidden(v); };
  return { hidden, toggle };
}

function MoneyEye({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  const t = useT();
  return (
    <div className="row" style={{ justifyContent: 'flex-end' }}>
      <button type="button" className="btn sm ghost" style={{ width: 'auto' }} aria-pressed={hidden} onClick={onToggle}>
        <Icon name={hidden ? 'eye' : 'eyeOff'} size={18} />{hidden ? t('اظهر المبالغ') : t('اخفي المبالغ')}
      </button>
    </div>
  );
}

const MONEY_TABS = ['dash', 'stats', 'accounts', 'report', 'customers'];

function Desk({ shop, reload }: { shop: MyShop; reload: () => void }) {
  const t = useT();
  const { me } = useSession();
  const mask = useMoneyMask();
  const simple = shop.mode === 'simple';
  const chain = shop.tier === 1;
  const native = useNative();
  const ios = useIosApp();
  const { custom, reload: reloadCustom } = useCustom(shop.id);
  const { logo, reload: reloadLogo } = useShopLogo(shop.id);
  // a part of the desk the owner decides on did not load: say so instead of showing it empty
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const failed = useCallback(() => setLoadErr(t('ماقدرناش نحمّل كل بيانات المحل. اتأكد من النت وحدّث الصفحة.')), [t]);
  // the invoice settings (tax / service %, header line) from «إعدادات الحسابات»
  const [acc, setAcc] = useState<AccSettings | null>(null);
  useEffect(() => { void call<AccSettings>('acc_settings_get', { p_shop: shop.id }).then(setAcc).catch(() => setAcc(null)); }, [shop.id]);
  // what this tier may open; «محل كبير» may also hide sections it does not use
  // the caller's role in this shop (owner, manager, cashier, accountant, barber): hides what it can't open (R26.1)
  const [access, setAccess] = useState<ShopAccess | null>(null);
  useEffect(() => { void call<ShopAccess>('shop_my_access', { p_shop: shop.id }).then(setAccess).catch(() => setAccess(null)); }, [shop.id]);
  // what the plan opens (plans.features, R5.8): the same list the database checks on every call
  const [features, setFeatures] = useState<string[] | null>(null);
  useEffect(() => { void call<{ features: string[] }>('shop_entitlements', { p_shop: shop.id }).then((e) => setFeatures(e.features)).catch(() => setFeatures(null)); }, [shop.id, shop.plan]);
  const canAutoAccept = features?.includes('auto_accept') ?? false;
  const has = (f: string) => (features ? features.includes(f) : !simple);
  const show = (k: Go) => {
    // the same rules as the plan comparison table (src/lib/desk-access.ts)
    if (!deskAllows(shop.mode, shop.tier, k as DeskSection, features)) return false;
    if (!roleAllows(access, k)) return false;
    return !(chain && k !== 'custom' && custom.hide.includes(k));
  };
  // the person's own bar (R8.6): pinned sections from «المزيد», synced with their settings; else the plan's bar
  const { prefs, setPrefs } = usePrefs();
  // simple or full desk (decisions 11, 12): the person's choice, else the shop's default (new shops start simple)
  const [viewDefault, setViewDefault] = useState<string | null>(null);
  useEffect(() => {
    void sb().from('shops').select('desk_view_default').eq('id', shop.id).maybeSingle().then(({ data }) => setViewDefault(data?.desk_view_default ?? null));
  }, [shop.id]);
  const view = resolveView(prefs.desk, viewDefault);
  const baseBar = deskNav(shop.plan, simple ? 'simple' : 'system', show('queue'));
  const barItems = pinNav(baseBar, prefs.bar, MORE,
    (k) => baseBar.some((b) => b.k === k) || (k === 'stats' ? simple : show(k as Go)));
  const bar = barItems.map((i) => i.k);
  const more = MORE.filter((m) => !bar.includes(m.k) && (m.k === 'stats' ? simple : show(m.k as Go)));
  const [favoriteKeys, setFavoriteKeys] = useState<string[] | null>(null);
  const [favoriteError, setFavoriteError] = useState(false);
  const [savingFavorites, setSavingFavorites] = useState(false);
  const favoriteSave = useRef(false);
  useEffect(() => {
    let current = true;
    void call<string[]>('desk_favorites_get', { p_shop: shop.id })
      .then(keys => { if (current) setFavoriteKeys(keys); })
      .catch(() => { if (current) setFavoriteError(true); });
    return () => { current = false; };
  }, [shop.id]);
  const sections = orderMore([...baseBar.filter(m => m.k !== 'more' && !bar.includes(m.k) &&
    !more.some(section => section.k === m.k) && (m.k === 'dash' || show(m.k as Go))), ...more], prefs.more);
  const favoriteOptions = [...barItems.filter(m => m.k !== 'more' && (m.k === 'dash' || show(m.k as Go))), ...sections];
  const favorites = (favoriteKeys ?? []).flatMap(key => favoriteOptions.filter(section => section.k === key));
  const toggleFavorite = async (key: string) => {
    if (!favoriteKeys || favoriteSave.current) return;
    favoriteSave.current = true;
    setSavingFavorites(true);
    setFavoriteError(false);
    try {
      const keys = favoriteKeys.includes(key) ? favoriteKeys.filter(k => k !== key) : [...favoriteKeys, key];
      setFavoriteKeys(await call<string[]>('desk_favorites_set', { p_shop: shop.id, p_keys: keys }));
    } catch {
      setFavoriteError(true);
    } finally {
      favoriteSave.current = false;
      setSavingFavorites(false);
    }
  };
  const { reqs, accepted, st, msg, setMsg, act, load } = useDesk(shop, !simple);
  const { info, reload: reloadInfo } = useDeskInfo(shop.id);
  const lastKey = `ehlaqly:desk-tab:${shop.id}`;
  const [tab, setTabRaw] = useState<Tab>(() => {
    let last: string | null = null;
    try { last = localStorage.getItem(lastKey); } catch { /* private mode */ }
    return deskStart(shop.plan, simple ? 'simple' : 'system', last, (k) => k === 'dash' || show(k as Go)) as Tab;
  });
  const chatBadges = useBookingChatBadges(tab === 'requests' ? [...reqs.map((r) => r.request_id), ...accepted.map((a) => a.group_id)] : []);
  const [identity, setIdentity] = useState<ShopIdentity | null>(null);
  const [imported, setImported] = useState(0);   // a sheet import finished: reload the lists (R9.16)
  const reloadIdentity = useCallback(() => {
    if (shop.owner) void call<ShopIdentity>('shop_approval_info', { p_shop: shop.id }).then(setIdentity).catch(failed);
  }, [shop.id, shop.owner, failed]);
  // the home's status: why the shop is hidden, days left in the plan, and the cards this person hid
  const [home, setHome] = useState<HomeStatus | null>(null);
  const reloadHome = useCallback(() => { void call<HomeStatus>('shop_home_status', { p_shop: shop.id }).then(setHome).catch(failed); }, [shop.id, failed]);
  useEffect(() => { reloadHome(); }, [reloadHome, shop.is_verified, shop.state, identity]);
  const [accStart, setAccStart] = useState<FinanceSection>('today');
  useEffect(() => { if (tab !== 'accounts') setAccStart('today'); }, [tab]);
  const [logView, setLogView] = useState<'list' | 'cal'>('list');
  useEffect(() => { if (tab !== 'log') setLogView('list'); }, [tab]);
  useEffect(() => { reloadIdentity(); }, [reloadIdentity, shop.is_verified]);
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const reloadSetup = useCallback(() => {
    if (shop.owner) void call<SetupStatus>('shop_setup_get', { p_shop: shop.id }).then(setSetup).catch(failed);
  }, [shop.id, shop.owner, failed]);
  useEffect(() => { reloadSetup(); }, [reloadSetup, tab, info]);
  // leaving «بيانات المحل» with unsaved changes asks first (U-1.3)
  const leaveOk = async () => !shopUnsaved.current || askConfirm(t('عندك تعديلات في بيانات المحل لسه متحفظتش. تسيبها؟'), { ok: t('سيبها') });
  const setTab = async (t: Tab, configure?: () => void, restoreScroll = true) => {
    if (t !== tab && !(await leaveOk())) return;
    configure?.();
    scrollMemory.save(tab); setTabRaw(t); if (restoreScroll) scrollMemory.restore(t);   // each page keeps its own scroll position (R6.4)
    try { localStorage.setItem(lastKey, t); } catch { /* private mode */ }   // Pro / Business reopen here (deskStart)
  };
  // «جولة سريعة» (R9.17): once per device for the owner, again from «المحل»; only parts this plan shows
  const [tour, setTour] = useState(false);
  useEffect(() => { if (shop.owner && !tourSeen(shop.id)) setTour(true); }, [shop.id, shop.owner]);
  const tourSteps = TOUR_STEPS.filter((s) => !s.tab || s.tab === 'dash' || s.tab === 'shop' || show(s.tab as Go));
  const [prefill, setPrefill] = useState<Prefill>(null);
  const [statsTick, setStatsTick] = useState(0);   // a walk-in was recorded: the numbers reload
  // opens on the shop data (or the sub-tab used last on this device); the plan comes last
  const [section, setSectionState] = useState<string>(() => {
    try { const last = sessionStorage.getItem('ehlaqly:shop-section'); if (last) return last; } catch { /* ignore */ }
    return simple ? 'info' : shop.owner ? 'info' : 'me';
  });
  const setSection = async (k: string) => { if (k !== section && !(await leaveOk())) return; setSectionState(k); try { sessionStorage.setItem('ehlaqly:shop-section', k); } catch { /* ignore */ } };
  const [setupTarget, setSetupTarget] = useState<SetupKey | null>(null);
  const openSetup = (key: SetupKey) => {
    if (key === 'services') { void setTab('services'); return; }
    void setTab('shop', () => {
      const k = key === 'team' ? 'team' : key === 'profile' ? 'me' : 'info';
      setSectionState(k);
      try { sessionStorage.setItem('ehlaqly:shop-section', k); } catch { /* ignore */ }
      setSetupTarget(key);
    }, false);
  };
  // The shop editor is lazy: wait for its actual target, not just the next animation frame.
  useEffect(() => {
    if (!setupTarget) return;
    const expectedSection = setupTarget === 'team' ? 'team' : setupTarget === 'profile' ? 'me' : 'info';
    if (tab !== 'shop' || section !== expectedSection) { setSetupTarget(null); return; }
    let frame = 0;
    const scroll = () => {
      const target = document.getElementById(`setup-${setupTarget}`);
      if (!target) return;
      observer.disconnect();
      frame = window.requestAnimationFrame(() => {
        target.scrollIntoView({ block: 'start' });
        setSetupTarget(null);
      });
    };
    const observer = new MutationObserver(scroll);
    observer.observe(document.body, { childList: true, subtree: true });
    scroll();
    return () => { observer.disconnect(); window.cancelAnimationFrame(frame); };
  }, [setupTarget, tab, section]);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 5000); return () => clearTimeout(t); }, [msg, setMsg]);

  // The dashboard keeps finished bookings available for checkout across dates.
  const finishing = useRef(new Set<string>());
  const finish = async (a: Accepted, billNow: boolean) => {
    if (finishing.current.has(a.id)) return;
    finishing.current.add(a.id);
    try {
      if (!(await act('shop_close_ticket', { p_ticket: a.id, p_outcome: has('pos') ? 'checkout' : 'done' }, t('الحجز خلص واتسجّل.')))) return;
      if (!billNow || simple || !show('pos')) return;
      const prices = bookedPrices(a.services, (k) => info?.services.find((s) => s.key === k)?.price ?? 0, a.price);
      let free = 0;
      if (a.free_visit) {   // the same gift the database gives (loyalty_gift); the sale applies it again on the server
        const { data } = await sb().from('shops').select('loyalty_reward, loyalty_value').eq('id', shop.id).maybeSingle();
        free = loyaltyGift({ reward: data?.loyalty_reward, value: data?.loyalty_value }, prices[a.services[0]] ?? 0);
      }
      setPrefill({ ticketId: a.id, name: a.name, phone: a.phone, services: a.services, prices, discount: Math.min(free, a.price) });
      setTab('pos');
    } finally {
      finishing.current.delete(a.id);
    }
  };
  const bill = (p: Prefill) => { setPrefill(p); setTab('pos'); };

  const shortcuts: DeskTile[] = [];
  const accounts = (sub: FinanceSection) => () => void setTab('accounts', () => setAccStart(sub));
  const shopSection = (next: string) => () => void setTab('shop', () => {
    setSectionState(next);
    try { sessionStorage.setItem('ehlaqly:shop-section', next); } catch { /* private mode */ }
  });
  if (show('requests')) {
    shortcuts.push(
      { key: 'calendar', label: 'المواعيد', icon: 'calendar', open: () => void setTab('log', () => setLogView('cal')) },
      { key: 'history', label: 'سجل الطلبات', icon: 'clock', open: () => void setTab('log', () => setLogView('list')) },
    );
  }
  if (shop.owner && show('accounts')) {
    shortcuts.push(
      { key: 'money', label: 'الخزنة', icon: 'cash', open: accounts('money') },
      { key: 'expenses', label: 'المصاريف', icon: 'receipt', open: accounts('expenses') },
      { key: 'payroll', label: 'الحضور والمرتبات', icon: 'users', open: accounts('staff') },
      { key: 'suppliers', label: 'المشتريات والموردين', icon: 'store', open: accounts('suppliers') },
    );
  }
  if (show('products')) shortcuts.push({ key: 'inventory', label: 'المخزون', icon: 'store', open: () => void setTab('products') });
  if (show('shop')) {
    if (shop.owner) shortcuts.push(
      { key: 'team', label: 'الفريق', icon: 'users', open: shopSection('team') },
      { key: 'loyalty', label: 'الولاء', icon: 'star', open: shopSection('offers') },
    );
    if (can(access, 'audit')) shortcuts.push({ key: 'audit', label: 'سجل العمليات', icon: 'shield', open: shopSection('audit') });
    shortcuts.push({ key: 'settings', label: 'إعدادات المحل', icon: 'gear', open: shopSection('info') });
  }
  // the shop's sub-sections: tabs on top on the phone, inside the sidebar on the computer
  const shopTabs: string[][] = (simple
    ? (shop.owner ? [['info', 'بيانات المحل', 'store'], ['services', 'الخدمات والأسعار', 'scissors'], ['team', 'الفريق', 'users'], ['me', 'ملفي', 'user'], ['plan', 'الباقة', 'wallet']] : [['info', 'بيانات المحل', 'store'], ['me', 'ملفي', 'user']])
    : shop.owner
    ? [['info', 'بيانات المحل', 'store'], ['offers', 'عروض', 'bell'], ['team', 'الفريق', 'users'], ['me', 'الحلاقين', 'user'], ['reviews', 'التقييمات', 'star'], ['qr', 'QR والشاشة', 'ticket'], ['plan', 'الاشتراك', 'wallet']]
    : [['me', 'ملفي', 'user'], ['reviews', 'التقييمات', 'star'], ['qr', 'QR والشاشة', 'ticket'], ['info', 'بيانات المحل', 'store']]
  ).concat(!simple && can(access, 'audit') ? [['audit', 'سجل العمليات', 'shield']] : []);
  const accountTools = (
    <>
      <AccountSettings />
      <FollowUs account audience="barber" plan={shop.plan} guide={<BarberGuide onTour={shop.owner ? () => setTour(true) : undefined} has={has} />} />
      <AccountEnd onSignOut={() => void sb().auth.signOut().then(() => location.assign('/login'))} />
    </>
  );
  const devices = <AccountDisclosure icon="monitor" label={t('الأجهزة المسجلة')} lazy><MyDevices /></AccountDisclosure>;
  const share = shop.owner && info && (
    <AccountDisclosure icon="share" label={t('مشاركة المحل')} lazy><ShareShop info={info} slug={shop.slug} /></AccountDisclosure>
  );

  return (
    <DeskViewCtx.Provider value={view}><ShopLogo.Provider value={logo}>
    <ReceiptNote.Provider value={chain ? custom.receipt_note : ''}>
    <ReceiptHeader.Provider value={acc?.receipt_header ?? ''}>
    <ReceiptSettings.Provider value={{ address: acc?.receipt_address ?? '', footer: acc?.receipt_footer ?? '', paper: acc?.paper ?? '80' }}>
    <BookingChatSheet />
    <div className={`desk${tab === 'pos' ? ' wide' : ''}${simple ? ' simple' : ''}`}>
      <DeskNav tab={tab} setTab={setTab} items={barItems} badge={reqs.length} sections={sections}
        favorites={favorites.filter(m => !bar.includes(m.k))} sub={tab === 'shop' ? shopTabs : []} section={section} setSection={setSection} />
      {MONEY_TABS.includes(tab) && <MoneyEye hidden={mask.hidden} onToggle={mask.toggle} />}
      <SupportSessionBanner key={shop.id} shopId={shop.id} owner={shop.owner} />
      {loadErr && <p className="err small" role="alert">{loadErr}</p>}
      {!shop.owner && tab === 'dash' && <CheckIn shopId={shop.id} />}
      {(tab === 'dash' || tab === 'requests' || tab === 'shop' || tab === 'stats') && <ShopHead shop={shop} act={act} identity={identity} home={home}
        onEdit={() => { setSection('info'); setTab('shop'); }} onReview={() => { reloadIdentity(); reloadHome(); }}
        onPlan={() => { setTab('shop'); setSection('plan'); setTimeout(() => document.getElementById('plan')?.scrollIntoView({ behavior: 'smooth' }), 50); }} />}
      {/* one notice at a time (owner, 2026-12-10): the first one that shows hides the rest until it is done or closed */}
      <div className="desk-alerts">
        {(tab === 'dash' || tab === 'requests') && shop.owner && <LocationNotice shopId={shop.id} onOpen={() => {
          history.replaceState(null, '', '#shop-place'); setSection('info'); void setTab('shop'); }} />}
        {(tab === (simple ? 'requests' : 'dash')) && shop.owner && <ShopSetup shop={shop.id} status={setup} onOpen={openSetup} onChange={reloadSetup} />}
        {(tab === 'dash' || tab === 'requests') && <NotifyPrompt text={t('شغّل الإشعارات عشان كل طلب جديد يرن على موبايلك حتى لو احلقلي مقفول.')} />}
        {!tour && tab === 'requests' && <FirstHint tab={tab} />}
      </div>
      {tab === 'dash' && !simple && <Dashboard shopId={shop.id} simple={simple} onGo={setTab} onBill={bill} show={show} chain={chain}
        owner={shop.owner} onExpense={accounts('expenses')} shortcuts={shortcuts}
        chairs={features?.includes('queue') && (shop.owner || can(access, 'queue')) && show('queue') ? st?.chairs ?? null : null}
        hide={home?.hide ?? null} onHide={(h) => setHome((x) => (x ? { ...x, hide: h } : x))}
        order={home?.order ?? null} onOrder={(o) => setHome((x) => (x ? { ...x, order: o } : x))} />}
      {!tour && tab !== 'requests' && <FirstHint tab={tab} />}
      {tab === 'log' && <RequestLog key={logView} shopId={shop.id} start={logView} />}
      {tab === 'stats' && has('money') && <WalkIn shopId={shop.id} info={info} onChange={() => setStatsTick((x) => x + 1)} />}
      {tab === 'stats' && <SimpleStats shopId={shop.id} refresh={statsTick} />}
      {tab === 'stats' && shop.owner && has('money') && <StartExpenses shopId={shop.id} />}
      {tab === 'accounts' && !simple && show('accounts') && <Accounts key={accStart} shopId={shop.id} start={accStart} />}
      {tab === 'custom' && chain && <Customize shopId={shop.id} owner={shop.owner} custom={custom} onSaved={() => void reloadCustom()} />}
      {tab === 'pos' && !simple && <Pos shopId={shop.id} info={info} prefill={prefill} onClearPrefill={() => setPrefill(null)} acc={acc} />}
      {tab === 'more' && (
        <MoreList view={view} onView={(v) => setPrefs({ desk: v })} items={sections} bar={barItems} shopName={t(shop.name)} planName={shop.plan_name} photo={info?.photos?.[0]} accountName={me.name} onOpen={(k) => setTab(k as Tab)}
          favorites={{ items: favorites, options: favoriteOptions, keys: favoriteKeys, busy: savingFavorites, error: favoriteError, toggle: toggleFavorite }}
          account={<>
            <AccountSection title={t('حسابي')}>
              {show('shop') && <AccountRow icon="user" label={t('بياناتي الشخصية')} onClick={shopSection('me')} />}
              {show('shop') && <AccountRow icon="store" label={t('بيانات المحل')} onClick={shopSection('info')} />}
              {devices}
            </AccountSection>
            {shop.owner && show('shop') && <AccountSection title={t('الحساب والاشتراك')}>
              <AccountRow icon="wallet" label={t('الاشتراك')} onClick={shopSection('plan')} />
              {share}
            </AccountSection>}
            {shop.owner && !ios && <AccountSection title={t('التسويق والنمو')}>
              <AccountDisclosure icon="star" label={t('التسويق')} lazy><MarketingCatalog key={shop.id} shopId={shop.id} /></AccountDisclosure>
              {canPreviewPromotion(shop.owner, shop.plan, !!ios) && <AccountDisclosure icon="shield" label={t('وثّق وروّج لمحلك')} lazy><PromotionCatalog /></AccountDisclosure>}
            </AccountSection>}
            {accountTools}
          </>}
          found={(q) => <DeskSearch shopId={shop.id} q={q} onGo={(k) => void setTab(k as Tab)} />} />
      )}
      {tab === 'invoices' && !simple && <Debts shopId={shop.id} owner={shop.owner} />}
      {tab === 'invoices' && !simple && <Invoices shopId={shop.id} />}
      {tab === 'customers' && !simple && show('customers') && <Customers shopId={shop.id} access={access} />}
      {tab === 'services' && <ServicesManager key={`s${imported}`} shopId={shop.id} owner={shop.owner} onChange={() => void reloadInfo()} />}
      {tab === 'services' && shop.owner && <SheetImport shopId={shop.id} kinds={['service']} onDone={() => { setImported((x) => x + 1); void reloadInfo(); }} />}
      {tab === 'products' && !simple && <ItemsManager key={`p${imported}`} shopId={shop.id} owner={shop.owner} kind="product" />}
      {tab === 'products' && !simple && shop.owner && <SheetImport shopId={shop.id} kinds={['product']} onDone={() => setImported((x) => x + 1)} />}
      {tab === 'drinks' && !simple && <ItemsManager key={`d${imported}`} shopId={shop.id} owner={shop.owner} kind="drink" />}
      {tab === 'drinks' && !simple && shop.owner && <SheetImport shopId={shop.id} kinds={['drink']} onDone={() => setImported((x) => x + 1)} />}
      {msg && <p className="note toast-note" role="status"><span>{msg}</span></p>}

      {tab === 'requests' && (
        <>
          {simple && has('money') && <button className="btn ghost" type="button" onClick={() => setTab('stats')}><Icon name="users" size={20} />{t('ضيف زبون من المحل')}</button>}
          {canAutoAccept && (
            <p className="small muted row"><Icon name={shop.auto_accept ? 'check' : 'bell'} size={16} />
              <span>{shop.auto_accept ? t('القبول التلقائي شغال.') : t('كل حجز لازم تأكده الأول. تقدر تغيّر ده من «المحل».')}</span></p>
          )}
          <HomeSummary shopId={shop.id} requests={reqs.length} queue={st ? st.queue.length : null} chairs={st?.chairs.length ?? 0}
            free={st?.chairs.filter((c) => c.status === 'free').length ?? 0} confirmed={accepted.length}
            showMoney={has('money') && show('report')} show={show} onGo={setTab} />
          <h2 className="desk-h"><Icon name="bell" size={22} />{t('طلبات جديدة')} ({reqs.length.toLocaleString(uiLocale())})</h2>
          {reqs.length ? reqs.map((r) => <RequestCard key={r.request_id} r={r} act={act} big={simple} shopId={shop.id} />)
            : <div className="empty-ico"><Icon name="bell" size={40} /><span>{t('مستني طلبات... أول ما زبون يطلب هيرن هنا.')}</span></div>}

          {accepted.length > 0 && <h2 className="desk-h"><Icon name="users" size={22} />{t('الحجوزات المؤكدة')} ({accepted.length.toLocaleString(uiLocale())})</h2>}
          <div className="desk-confirmed">
          {accepted.map((a) => {
            const whatsapp = bookingWhatsApp(a.phone);
            return (
              <div key={a.id} className="card grid gap-2 acc-card">
                <div className="between"><b>{a.no != null && a.status !== 'booked' ? `#${a.no} · ` : ''}{t(a.name)}</b><span className="num">{a.services.length ? `${a.price} ${t('جنيه')}` : t('السعر يتحدد في المحل')}</span></div>
                {a.booking_no != null && <span className="small">{t('رقم الحجز')} <strong className="num">{a.booking_no.toLocaleString(uiLocale())}</strong></span>}
                {a.scheduled_at && <span className="appt"><Icon name="clock" size={16} />{t('ميعاد:')} {dayTime(a.scheduled_at)}</span>}
                <span className="small">{t(svcName(a.services))}{a.style && <> · <b className="style-tag">{styleName(a.style)}</b></>}{a.note && <span className="muted"> · «{t(a.note)}»</span>}</span>
                {a.group_id && a.status !== 'booked' && !a.services.length && info && roleAllows(access, 'queue') &&
                  <ArrivalServices ticketId={a.id} services={info.services} act={act} />}
                {a.free_visit && <span className="pill warn"><Icon name="gift" size={14} />{t('هدية الولاء')}</span>}
                {a.arrival && a.arrival !== 'none' && <span className={`pill${a.arrival === 'late' ? ' warn' : ' ok'}`}>{t(ARRIVAL[a.arrival] ?? a.arrival)}{a.arrival === 'late' && a.late_min ? ` · ${t('{v0} دقيقة', { v0: a.late_min })}` : ''}</span>}
                {a.group_id && a.can_chat !== false && <BookingChat group={a.group_id} unread={chatBadges[a.group_id] ?? 0} onChange={load} />}
                {a.group_id && simple && a.status === 'queued' && <button className="btn ghost" onClick={() => act('shop_call_simple', { p_ticket: a.id })}>
                  <Icon name="bell" size={20} />{t('نادي الزبون')}
                </button>}
                <div className="icon-actions">
                  {a.phone && <a className="ia call" href={`tel:${a.phone}`}><Icon name="phone" size={24} /><span>{t('اتصل')}</span></a>}
                  {whatsapp && <a className="ia call" href={whatsapp} target="_blank" rel="noreferrer"><Icon name="chat" size={24} /><span>{t('واتساب')}</span></a>}
                  {['booked', 'queued', 'called'].includes(a.status) && (
                    <button className="ia no" onClick={async () => {
                      const reason = await askText(t('اكتب سبب الإلغاء.'), { ok: t('الغي'), required: true });
                      if (reason?.trim()) await act('shop_queue_cancel', { p_ticket: a.id, p_reason: reason.trim() }, t('الحجز اتلغى واتبلغ الزبون.'));
                    }}><Icon name="x" size={24} /><span>{t('الغي')}</span></button>
                  )}
                  {a.status !== 'booked' && (
                    <>
                      {!simple && show('pos') ? <>
                        <button type="button" className="ia ok" onClick={() => void finish(a, true)}><Icon name="receipt" size={24} /><span>{t('خلص واعمل الفاتورة')}</span></button>
                        <button type="button" className="ia ok" onClick={() => void finish(a, false)}><Icon name="clock" size={24} /><span>{t('خلص والفاتورة بعدين')}</span></button>
                      </> : <button type="button" className="ia ok" onClick={() => void finish(a, false)}><Icon name="check" size={24} /><span>{t('تم تقديم الخدمة')}</span></button>}
                      <button className="ia no" onClick={async () => { if (await askConfirm(t('تسجّل إن {name} مجاش؟ ده بيتحسب عليه.', { name: a.name }), { danger: true, ok: t('مجاش') })) await act('shop_close_ticket', { p_ticket: a.id, p_outcome: 'no_show' }, t('اتسجل إنه مجاش.')); }}><Icon name="alert" size={24} /><span>{t('مجاش')}</span></button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
          </div>
          <RecentBookingChats shop={shop.id} />
        </>
      )}

      <GuidedTour shopId={shop.id} open={tour} steps={tourSteps} onGo={(k) => void setTab(k as Tab)} onClose={() => setTour(false)} />
      {tab === 'queue' && st && <QueueTab st={st} act={act} />}

      {tab === 'report' && !simple && <Reports shopId={shop.id} owner={shop.owner} />}

      {tab === 'shop' && (
        <div className="grid gap-3">
          {shop.owner && ios === false && <ReferralCard shopId={shop.id} slug={shop.slug} name={shop.name} />}
          <div className="tool-tabs shop-tabs" role="tablist">
            {shopTabs.map(([k, l, i]) => (
              <button key={k} role="tab" aria-selected={section === k} className={`tool-tab${section === k ? ' on' : ''}`} onClick={() => setSection(k)}><Icon name={i} size={20} />{t(l)}</button>
            ))}
          </div>
          {section === 'plan' && shop.owner && (
            <>
              <section id="plan" className="grid gap-3">{ios === null ? null : ios ? <p className="note"><Icon name="wallet" size={18} /><b>{shop.plan_name}</b></p> : native
                ? <p className="note"><Icon name="wallet" size={18} /><span><b>{shop.plan_name}</b><br />{MANAGE_ON_WEB}</span></p>
                : <Subscribe shopId={shop.id} onChange={reload} />}</section>
              {ios === false && !simple && <ReferralPanel shopId={shop.id} />}
            </>
          )}
          {section === 'offers' && shop.owner && !simple && (<><OffersPanel shopId={shop.id} /><LoyaltySetting shopId={shop.id} /></>)}
          {section === 'services' && shop.owner && simple && <ServicesManager key={`s${imported}`} shopId={shop.id} owner onChange={() => void reloadInfo()} />}
          {section === 'services' && shop.owner && simple && <SheetImport shopId={shop.id} kinds={['service']} onDone={() => { setImported((x) => x + 1); void reloadInfo(); }} />}
          {section === 'team' && shop.owner && <div id="setup-team"><TeamPanel key={`t${imported}`} shopId={shop.id} shopName={t(shop.name)} /></div>}
          {section === 'team' && shop.owner && <SheetImport shopId={shop.id} kinds={['worker']} onDone={() => setImported((x) => x + 1)} />}
          {section === 'me' && <div id="setup-profile" className="grid gap-3"><BarberProfileEditor shopId={shop.id} owner={shop.owner} /><ChangePassword /><LinkedAccounts /><LinkWays /><ExportMyData />{!shop.owner && <MyPay shopId={shop.id} />}</div>}
          {section === 'audit' && can(access, 'audit') && <AuditLog shopId={shop.id} />}
          {section === 'reviews' && <ReviewsPanel shopId={shop.id} owner={shop.owner} />}
          {section === 'qr' && <QrPanel slug={shop.slug} name={shop.name} />}
          {section === 'info' && (
            <>
              {shop.owner && <div className="grid gap-1"><b className="desk-h"><Icon name="user" size={20} />{t('صاحب المحل')}</b><BarberProfileEditor shopId={shop.id} owner /></div>}
              {shop.owner && identity && <ShopContact shop={shop.id} identity={identity} publicListing={shop.plan !== 'system'} onSaved={() => { reloadIdentity(); reload(); }} />}
              {canAutoAccept && <AcceptSetting shop={shop} act={act} reload={reload} />}
              {shop.owner && <AutoCloseSetting shop={shop} act={act} />}
              {simple && shop.owner && <LoyaltySetting shopId={shop.id} />}
              {!shop.owner && <HoursEditor shopId={shop.id} owner={false} />}
              {shop.owner && <LogoEditor shopId={shop.id} logo={logo} onChange={() => void reloadLogo()} />}
              <ShopEditor shopId={shop.id} info={info} owner={shop.owner} onSaved={() => { void reloadInfo(); reloadIdentity(); reload(); }}
                onAddService={() => setTab('services')} />
            </>
          )}
          <AccountSection>
            <AccountRow href={`/s/${shop.slug}?preview=1`} icon="external" label={t('شوف صفحة محلك زي الزبون')} />
            <AccountRow icon="gear" label={t('إعدادات الحساب والمساعدة')} onClick={() => void setTab('more')} />
          </AccountSection>
        </div>
      )}
    </div>
    </ReceiptSettings.Provider>
    </ReceiptHeader.Provider>
    </ReceiptNote.Provider>
    </ShopLogo.Provider></DeskViewCtx.Provider>
  );
}

function AcceptSetting({ shop, act, reload }: { shop: MyShop; act: Act; reload: () => void }) {
  const t = useT();
  const [auto, setAuto] = useState(shop.auto_accept);
  const pick = async (on: boolean) => {
    if (await act('shop_set_auto_accept', { p_shop: shop.id, p_on: on }, on ? t('القبول التلقائي اشتغل.') : t('كل حجز هيستنى تأكيدك.'))) { setAuto(on); reload(); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="check" size={22} />{t('إزاي الحجوزات تدخل؟')}</h2>
      <label className="opt-row"><input type="radio" name="accept" checked={!auto} onChange={() => pick(false)} disabled={!shop.owner} />
        <span><b>{t('أأكد الأول')}</b><span className="muted small">{t('كل طلب بيرن عندك وإنت تقبل أو ترفض.')}</span></span></label>
      <label className="opt-row"><input type="radio" name="accept" checked={auto} onChange={() => pick(true)} disabled={!shop.owner} />
        <span><b>{t('اقبل تلقائي')}</b><span className="muted small">{t('الحجز يدخل الدور على طول ويوصلك إشعار. لو الباقة اتملت بيستنى تأكيدك.')}</span></span></label>
      {!shop.owner && <span className="muted small">{t('صاحب المحل بس اللي يغيّر الإعدادات.')}</span>}
    </section>
  );
}

/** R11.5: how long the service has run, and how much is left or over. Ticks every second. */
function ServiceTimer({ started, ends }: { started: string; ends?: string | null }) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const run = Math.max(0, Math.floor((now - new Date(started).getTime()) / 1000));
  const left = ends ? Math.round((new Date(ends).getTime() - now) / 60000) : null;
  const mmss = `${Math.floor(run / 60)}:${String(run % 60).padStart(2, '0')}`;
  return (
    <span className={`small ${left != null && left < 0 ? 'pill warn' : 'muted'}`} role="timer" aria-live="off">
      <Icon name="clock" size={14} /> <span className="num" dir="ltr">{mmss}</span>
      {left != null && (left >= 0 ? <> · {t('فاضل حوالي {m} دقيقة', { m: left })}</> : <> · {t('عدّى الوقت بـ {m} دقيقة', { m: -left })}</>)}
    </span>
  );
}

function QueueTab({ st, act }: { st: State; act: Act }) {
  const t = useT();
  // R11.4: drag a waiting customer onto another one to put them right before; «قدّم» does the same without a mouse
  const [drag, setDrag] = useState<string | null>(null);
  const moveBefore = (id: string, before: string) => { if (id !== before) void act('shop_queue_reorder', { p_ticket: id, p_before: before }, t('اترتب الدور.')); };
  return (
    <div className="desk-queue">
      <section className="grid gap-3" aria-labelledby="desk-chairs-heading">
      <h2 className="desk-h" id="desk-chairs-heading"><Icon name="chair" size={22} />{t('الكراسي')}</h2>
      <div className="bchairs">
        {st.chairs.map((c, i) => (
          <div key={c.id} className={`bchair ${c.status}`}>
            <div className="row"><Icon name="chair" size={22} /><b className="flex-1"><span className="num">{(i + 1).toLocaleString(uiLocale())}</span> · {c.barber}</b>
              <span className={`pill ${c.status === 'busy' ? 'busy' : c.status === 'free' ? 'ok' : c.status === 'waiting' ? 'warn' : 'off'}`}>
                {c.status === 'busy' ? t('بيحلق') : c.status === 'free' ? t('فاضي') : c.status === 'waiting' ? t('مستني زبون')
                  : t('مقفول')}</span></div>
            {c.status === 'busy' && c.started_at && <span className="row" style={{ gap: 6 }}>
              {c.customer && <b className="small">{t(c.customer)}</b>}<ServiceTimer started={c.started_at} ends={c.ends_at} /></span>}
            <div className="bc-actions">
              {c.status === 'busy' && <button className="btn sm" onClick={() => act('shop_finish', { p_chair: c.id })}><Icon name="check" size={16} />{t('خلص')}</button>}
              {c.status === 'free' && <button className="btn sm" onClick={() => act('shop_start_next', { p_chair: c.id })}><Icon name="scissors" size={16} />{t('ابدأ اللي عليه الدور')}</button>}
              {c.status === 'waiting' && <>
                <button className="btn sm" onClick={() => act('shop_arrived', { p_chair: c.id })}>{t('وصل، ابدأ')}</button>
                <button className="btn sm danger" onClick={async () => { if (await askConfirm(t('تسجّل إن الزبون مجاش؟ ده بيتحسب عليه.'), { danger: true, ok: t('مجاش') })) await act('shop_no_show', { p_chair: c.id }); }}>{t('مجاش')}</button>
              </>}
              {(c.status === 'free' || c.status === 'off') && (
                <button className={`btn sm ${c.status === 'off' ? '' : 'ghost'}`} aria-pressed={c.status !== 'off'}
                  onClick={() => act('shop_chair_state', { p_chair: c.id, p_state: c.status === 'off' ? 'free' : 'break' })}>
                  <Icon name="lock" size={16} />{c.status === 'off' ? t('افتح الكرسي') : t('اقفل الكرسي')}</button>
              )}
            </div>
          </div>
        ))}
      </div>
      </section>
      <section className="grid gap-3" aria-labelledby="desk-queue-heading">
      <h2 className="desk-h" id="desk-queue-heading"><Icon name="users" size={22} />{t('الدور (')}{st.queue.length.toLocaleString(uiLocale())})</h2>
      {st.queue.length ? st.queue.map((q, i) => (
        <div key={q.id} className={`qitem${drag === q.id ? ' dragging' : ''}`} draggable
          onDragStart={(e) => { setDrag(q.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDrag(null)}
          onDragOver={(e) => { if (drag && drag !== q.id) e.preventDefault(); }}
          onDrop={(e) => { e.preventDefault(); if (drag) moveBefore(drag, q.id); setDrag(null); }}
          title={t('اسحبه فوق زبون تاني عشان يبقى قبله')}><span className="qno num">#{q.no}</span>
          <div className="qmain"><b>{t(q.name)}</b>{q.services ? svcName(q.services) : ''} {t('· يبدأ بعد حوالي')} {Math.ceil(q.start_min)} {t('دقيقة')}</div>
          {q.checked_in === false && <span className="pill warn">{t('لسه موصلش')}</span>}
          {q.late_min ? <span className="pill warn">{t('هيتأخر {v0} د', { v0: q.late_min })}</span> : null}
          {q.arrival === 'on_way' && <span className="pill">{t('في الطريق')}</span>}
          {q.arrival === 'arrived' && <span className="pill ok">{t('وصل المحل')}</span>}
          {q.chat && <button type="button" className="btn sm ghost" aria-label={t('تواصل مع الزبون')} onClick={() => openBookingChat(q.chat!)}><Icon name="chat" size={16} /></button>}
          <span className="row" style={{ gap: 4 }}>
            {i > 0 && <button className="btn sm ghost" aria-label={t('قدّمه خطوة في الدور')} onClick={() => moveBefore(q.id, st.queue[i - 1].id)}>{t('قدّم')}</button>}
            {st.chairs.length > 1 && (
              <select className="input sm" aria-label={t('انقله لكرسي')} value="" style={{ width: 'auto' }}
                onChange={(e) => { const v = e.target.value; if (v) void act('shop_queue_move', { p_ticket: q.id, p_chair: v === 'any' ? null : v }, t('اتنقل.')); }}>
                <option value="">{t('انقله لكرسي')}</option>
                <option value="any">{t('أي كرسي فاضي')}</option>
                {st.chairs.map((c) => <option key={c.id} value={c.id}>{c.barber}</option>)}
              </select>
            )}
            <button className="btn sm ghost" onClick={() => act('shop_queue_skip', { p_ticket: q.id }, t('رجع لآخر الدور.'))} title={t('آخر الدور')}>{t('آخر الدور')}</button>
            <button className="btn sm ghost danger" onClick={async () => {
              const why = await askText(t('اكتب سبب الإلغاء.'), { ok: t('الغي'), required: true });
              if (why?.trim()) await act('shop_queue_cancel', { p_ticket: q.id, p_reason: why }, t('اتلغى الدور.'));
            }}>{t('الغي')}</button>
          </span>
        </div>
      )) : <div className="empty-ico"><Icon name="users" size={40} /><span>{t('الدور فاضي.')}</span></div>}
      </section>
    </div>
  );
}

/** Owner turns the loyalty card on/off: every 10th finished visit is free (the first service). */
function LoyaltySetting({ shopId }: { shopId: string }) {
  const t = useT();
  const text = useLoyaltyText();
  const [on, setOn] = useState<boolean | null>(null);
  const [rule, setRule] = useState<{ every: string; reward: 'free_service' | 'percent' | 'amount'; value: string }>({ every: '10', reward: 'free_service', value: '' });
  const [saved, setSaved] = useState<LoyaltyRule>({});
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    void sb().from('shops').select('loyalty10, loyalty_every, loyalty_reward, loyalty_value').eq('id', shopId).maybeSingle().then(({ data }) => {
      setOn(!!data?.loyalty10);
      if (data) {
        const r = { every: data.loyalty_every ?? 10, reward: data.loyalty_reward ?? 'free_service', value: data.loyalty_value ?? 0 };
        setSaved(r); setRule({ every: String(r.every), reward: r.reward, value: r.value ? String(r.value) : '' });
      }
    });
  }, [shopId]);
  if (on === null) return null;
  const flip = async () => {
    setMsg(null);
    try { await call('shop_set_loyalty', { p_shop: shopId, p_on: !on }); setOn(!on); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const save = async () => {
    setMsg(null);
    try {
      const r = await call<LoyaltyRule>('shop_loyalty_config', { p_shop: shopId, p_every: Number(rule.every), p_reward: rule.reward, p_value: Number(rule.value || 0) });
      setSaved(r); setMsg({ ok: true, t: t('اتحفظ ✓') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const rewards: [LoyaltyRule['reward'] & string, string][] = [['free_service', 'أول خدمة ببلاش'], ['percent', 'خصم نسبة'], ['amount', 'خصم مبلغ']];
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="gift" size={22} />{t('كارت الولاء')}</h2>
      <label className="opt-row"><input type="checkbox" checked={on} onChange={flip} />
        <span><b>{text(saved)}</b><span className="muted small">{t('الزبون بياخد ختم مع كل زيارة بتخلص. في الزيارة اللي بتختارها بياخد الهدية على أول خدمة، والطلب بيظهرلك عليه «هدية الولاء». ده بيرجّع الزباين ليك.')}</span></span></label>
      {on && (
        <>
          <label className="field"><span className="small muted">{t('الهدية في الزيارة رقم (من 3 لـ 30)')}</span>
            <input className="input num" dir="ltr" inputMode="numeric" value={rule.every} onChange={(e) => setRule({ ...rule, every: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>
          <div className="chips" role="radiogroup" aria-label={t('نوع الهدية')}>
            {rewards.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={rule.reward === k} className={`chip${rule.reward === k ? ' on' : ''}`} onClick={() => setRule({ ...rule, reward: k })}>{t(l)}</button>)}
          </div>
          {rule.reward !== 'free_service' && (
            <label className="field"><span className="small muted">{rule.reward === 'percent' ? t('نسبة الخصم ٪ (من 5 لـ 100)') : t('مبلغ الخصم بالجنيه')}</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={rule.value} onChange={(e) => setRule({ ...rule, value: e.target.value.replace(/\D/g, '').slice(0, 5) })} /></label>
          )}
          <button className="btn sm" style={{ justifySelf: 'start' }} onClick={save}>{t('احفظ')}</button>
        </>
      )}
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
    </section>
  );
}

/** No shop yet: register your own shop, or join a shop you work at with its code. */
function JoinOrRegister({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<'own' | 'join'>('own');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<JoinResult | null>(null);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const previous = useRef<JoinRequest[] | null>(null);
  const load = useCallback(async () => {
    const list = await call<JoinRequest[]>('my_shop_join_requests');
    if (previous.current === null && list.some((r) => r.status === 'pending')) setMode('join');
    if (list.some((r) => r.status === 'accepted' && previous.current?.some((old) => old.id === r.id && old.status === 'pending'))) onDone();
    previous.current = list;
    setRequests(list);
  }, [onDone]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void load().catch(() => setErr('ماقدرناش نحمّل طلبات الانضمام. اتأكد من النت.')); };
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [load]);
  const join = async () => {
    setErr(null); setResult(null); setBusy(true);
    try {
      const me = await myProfile();
      if (!me?.phone) throw new Error('كمّل بيانات حسابك (الاسم والرقم) الأول.');
      const reply = await call<{ status: JoinResult }>('request_shop_join', { p_name: me.full_name, p_phone: me.phone, p_code: code });
      setResult(reply.status);
      if (reply.status === 'member') onDone();
      if (reply.status === 'pending') { setCode(''); await load(); }
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="grid gap-3">
      <div className="seg two">
        <button className={`seg-btn${mode === 'own' ? ' on' : ''}`} onClick={() => setMode('own')}><Icon name="store" size={26} />{t('عندي محل')}</button>
        <button className={`seg-btn${mode === 'join' ? ' on' : ''}`} onClick={() => setMode('join')}><Icon name="users" size={26} />{t('بشتغل في محل')}</button>
      </div>
      {mode === 'own' ? <RegisterShop onDone={onDone} /> : (
        <div className="card grid gap-3" style={{ maxWidth: 480 }}>
          <h1 className="h3">{t('انضم لمحل بكود')}</h1>
          <span className="muted small">{t('اطلب الكود من صاحب المحل. هتدخل الفريق بعد موافقته.')}</span>
          <input className="input num" dir="ltr" aria-label={t('كود الانضمام')} placeholder={t('كود الانضمام')} value={code} onChange={(e) => setCode(staffInviteInput(e.target.value))} />
          {err && <p className="err" role="alert">{t(err)}</p>}
          {result && <p className="note" role="status">{t(JOIN_RESULT[result])}</p>}
          <button className="btn lg" disabled={busy || ![10, 12].includes(code.length)} onClick={join}>{t(busy ? 'بنبعت الطلب...' : 'ابعت طلب انضمام')}</button>
          {requests.length > 0 && <ul className="grid gap-2" aria-label={t('طلبات الانضمام')}>
            {requests.map((r) => <li key={r.id} className="between"><b>{r.shop}</b><span className="small">{t(JOIN_STATUS[r.status])}</span></li>)}
          </ul>}
        </div>
      )}
    </div>
  );
}

/** «محل بسيط»: write down expenses (rent, bills...) and see the month's income minus expenses. */
function StartExpenses({ shopId }: { shopId: string }) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [r, setR] = useState<{ income: number; expenses: number | null; profit: number | null } | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const to = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const from = to.slice(0, 8) + '01';
  useEffect(() => { void call<{ income: number; expenses: number | null; profit: number | null }>('shop_report', { p_shop: shopId, p_from: from, p_to: to }).then((x) => { setR(x); setLoadErr(false); }).catch(() => setLoadErr(true)); }, [shopId, from, to, tick]);
  return (
    <div className="grid gap-3">
      {loadErr && <p className="err small" role="alert">{t('ماقدرناش نحمّل صافي الشهر. حدّث الصفحة.')}</p>}
      {r && r.profit != null && (
        <div className="kpi acc-net"><Icon name="chart" size={22} /><b className="num">{r.profit.toLocaleString(uiLocale())}</b>
          <span>{t('صافي الشهر =')} {r.income.toLocaleString(uiLocale())} {t('دخل −')} {(r.expenses ?? 0).toLocaleString(uiLocale())} {t('مصاريف')}</span></div>
      )}
      <ExpensesPanel shopId={shopId} from={from} to={to} onChange={() => setTick((x) => x + 1)} />
    </div>
  );
}

/** Admin 2.0 §22: tells the shop's team while احلقلي support is looking at the shop; the owner can end it at once. */
function SupportSessionBanner({ shopId, owner }: { shopId: string; owner: boolean }) {
  const t = useT();
  const [s, setS] = useState<{ reason: string; expires_at: string } | null>(null);
  // every minute while the desk is visible (refactor PR 9: no polling from a hidden tab)
  usePoll(() => call<{ reason: string; expires_at: string } | null>('shop_support_active', { p_shop: shopId })
    .then((x) => setS(x && typeof x === 'object' && 'reason' in x ? x : null)), 60000);
  if (!s) return null;
  return (
    <div className="note sub-banner soon" role="status"><Icon name="alert" size={18} />
      <span>{t('فريق احلقلي فاتح جلسة دعم لمحلك (للاطلاع بس) لحد {time}. السبب: {reason}', {
        time: new Date(s.expires_at).toLocaleTimeString(uiLocale(), { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }), reason: s.reason })}</span>
      {owner && <button type="button" className="link-btn" onClick={() => void call('shop_support_end_mine', { p_shop: shopId }).then(() => setS(null)).catch(() => {})}>{t('انهِ الجلسة')}</button>}
    </div>
  );
}
