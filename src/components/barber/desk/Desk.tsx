import { Loading, scrollMemory } from '@/components/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { call, sb } from '@/lib/sb';
import Icon from '@/components/Icon';
import { AccountDisclosure, AccountEnd, AccountRow, AccountSection, AccountSettings } from '@/components/AccountMenu';
import { useSession } from '@/lib/session';
import NotifyPrompt from '@/components/NotifyPrompt';
import { useDeskInfo } from '@/components/barber/ReceiptDesk';
import { shopUnsaved } from '@/components/barber/shop-unsaved';
import GuidedTour, { FirstHint, TOUR_STEPS, tourSeen } from '@/components/barber/GuidedTour';
import HoursEditor from '@/components/barber/HoursEditor';
import LinkWays from '@/components/LinkWays';
import Dashboard, { type DeskTile, type Go } from '@/components/barber/Dashboard';
import DeskSearch from '@/components/barber/DeskSearch';
import { can, roleAllows, type ShopAccess } from '@/lib/shop-roles';
import { bookedPrices, type Prefill } from '@/components/barber/pos-lib';
import Customize, { ReceiptHeader, ReceiptSettings, ReceiptNote, useCustom } from '@/components/barber/Customize';
import type { AccountSection as FinanceSection } from '@/components/barber/Accounts';
import { MANAGE_ON_WEB, useIosApp, useNative } from '@/lib/useNative';
import { deskAllows, deskNav, deskStart, pinNav, type DeskSection } from '@/lib/desk-access';
import { canPreviewPromotion } from '@/lib/promotion-catalog';
import { usePrefs, useT } from '@/lib/prefs-context';
import dynamic from 'next/dynamic';
import { ShopLogo, useShopLogo } from '@/components/barber/shop-logo';
import MoreList from '@/components/barber/MoreList';
import { orderMore } from '@/lib/more-order';
import type { SetupKey, SetupStatus } from '@/components/barber/shop-setup';
import ShopContact, { type ShopIdentity } from '@/components/barber/ShopContact';
import LocationNotice from '@/components/barber/LocationNotice';
import { type HomeStatus } from '@/components/barber/home-lib';
import { MyPay } from '@/components/barber/PaySlips';
import { BookingChatSheet, useBookingChatBadges } from '@/components/BookingChat';
import { askConfirm } from '@/components/Dialogs';
import { loyaltyGift } from '@/components/LoyaltyCard';
import { resolveView } from '@/lib/desk-view';
import { DeskViewCtx } from '@/components/barber/DeskView';
import { RequestsTab } from './RequestsTab';
import { useDeskBoot } from './boot';
import { type MyShop, type Accepted } from './types';
import { useMoneyMask, type AccSettings, MORE, type Tab, DeskNav, MONEY_TABS, MoneyEye } from './nav';
import { useDesk } from './useDesk';
import { SupportSessionBanner, ShopHead, StartExpenses, LoyaltySetting, AcceptSetting, AutoCloseSetting } from './controls';
import { QueueTab } from './QueueTab';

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

const RequestLog = dynamic(() => import('@/components/barber/RequestLog'), { loading: () => <Loading inline /> });

const Pos = dynamic(() => import('@/components/barber/Pos'), { loading: () => <Loading inline /> });

const Customers = dynamic(() => import('@/components/barber/Customers'), { loading: () => <Loading inline /> });

const AuditLog = dynamic(() => import('@/components/barber/AuditLog'), { loading: () => <Loading inline /> });

const SimpleStats = dynamic(() => import('@/components/barber/SimpleStats'), { loading: () => <Loading inline /> });

const ShopSetup = dynamic(() => import('@/components/barber/ShopSetup'), { loading: () => <Loading inline /> });

const LogoEditor = dynamic(() => import('@/components/barber/LogoEditor'), { loading: () => <Loading inline /> });

/**
 * The shop's desk, by tier. «محل بسيط»: الطلبات · الأرقام · ملفي. The system tiers:
 *  الرئيسية (today's numbers, what's next, every section) · الطلبات (accept / reject, call, close)
 *  بيع (the POS: services, products, drinks → invoice) · الدور (system tiers)
 *  المزيد: reports, invoices, customers, services, products, drinks and the shop settings.
 */
export function Desk({ shop, reload }: { shop: MyShop; reload: () => void }) {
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
  const first = useDeskBoot(shop.id);   // the desk's first reads come in one desk_boot request
  const [acc, setAcc] = useState<AccSettings | null>(null);
  useEffect(() => { void first('acc', () => call<AccSettings>('acc_settings_get', { p_shop: shop.id })).then(setAcc).catch(() => setAcc(null)); }, [shop.id, first]);
  // what this tier may open; «محل كبير» may also hide sections it does not use
  // the caller's role in this shop (owner, manager, cashier, accountant, barber): hides what it can't open (R26.1)
  const [access, setAccess] = useState<ShopAccess | null>(null);
  useEffect(() => { void first('access', () => call<ShopAccess>('shop_my_access', { p_shop: shop.id })).then(setAccess).catch(() => setAccess(null)); }, [shop.id, first]);
  // what the plan opens (plans.features, R5.8): the same list the database checks on every call
  const [features, setFeatures] = useState<string[] | null>(null);
  useEffect(() => { void first('entitlements', () => call<{ features: string[] }>('shop_entitlements', { p_shop: shop.id })).then((e) => setFeatures(e.features)).catch(() => setFeatures(null)); }, [shop.id, shop.plan, first]);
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
    void first('favorites', () => call<string[]>('desk_favorites_get', { p_shop: shop.id }))
      .then(keys => { if (current) setFavoriteKeys(keys); })
      .catch(() => { if (current) setFavoriteError(true); });
    return () => { current = false; };
  }, [shop.id, first]);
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
    if (shop.owner) void first('identity', () => call<ShopIdentity>('shop_approval_info', { p_shop: shop.id })).then(setIdentity).catch(failed);
  }, [shop.id, shop.owner, failed, first]);
  // the home's status: why the shop is hidden, days left in the plan, and the cards this person hid
  const [home, setHome] = useState<HomeStatus | null>(null);
  const reloadHome = useCallback(() => { void first('home', () => call<HomeStatus>('shop_home_status', { p_shop: shop.id })).then(setHome).catch(failed); }, [shop.id, failed, first]);
  useEffect(() => { reloadHome(); }, [reloadHome, shop.is_verified, shop.state, identity]);
  const [accStart, setAccStart] = useState<FinanceSection>('today');
  useEffect(() => { if (tab !== 'accounts') setAccStart('today'); }, [tab]);
  const [logView, setLogView] = useState<'list' | 'cal'>('list');
  useEffect(() => { if (tab !== 'log') setLogView('list'); }, [tab]);
  useEffect(() => { reloadIdentity(); }, [reloadIdentity, shop.is_verified]);
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const reloadSetup = useCallback(() => {
    if (shop.owner) void first('setup', () => call<SetupStatus>('shop_setup_get', { p_shop: shop.id })).then(setSetup).catch(failed);
  }, [shop.id, shop.owner, failed, first]);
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

      {tab === 'requests' && <RequestsTab shop={shop} simple={simple} has={has} show={show} canAutoAccept={canAutoAccept} reqs={reqs} accepted={accepted}
        st={st} act={act} info={info} access={access} chatBadges={chatBadges} onGo={setTab} finish={finish} reload={load} />}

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
