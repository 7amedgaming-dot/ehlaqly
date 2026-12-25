'use client';
import { useT } from '@/lib/prefs-context';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSlide } from '@/components/useSlide';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import RoleGate from '@/components/RoleGate';
import Icon from '@/components/Icon';
import AdminOps from '@/components/AdminOps';
import AdminAlerts from '@/components/AdminAlerts';
import AdminStats from '@/components/AdminStats';
import AdminPendingShops from '@/components/AdminPendingShops';
import AdminPayments from '@/components/AdminPayments';
import { call, sb, sbAvailable } from '@/lib/sb';
import HomeLogo from '@/components/HomeLogo';
import HeaderTools from '@/components/HeaderTools';
import Assistant from '@/components/Assistant';
import AdminSecurity, { MfaCode } from '@/components/AdminSecurity';
import { can, platformMe, type PlatformMe, type PlatformPerm } from '@/lib/platform';
import { Loading } from '@/components/ui';

import { AdminSearch, type SearchGo } from '@/components/AdminSearch';
const AdminShopDetail = lazy(() => import('@/components/AdminShopDetail').then((m) => ({ default: m.AdminShopDetail })));
const AdminGeo = lazy(() => import('@/components/AdminGeo'));
const AdminCustomerAreas = lazy(() => import('@/components/AdminCustomerAreas'));
const AdminShopLocations = lazy(() => import('@/components/AdminShopLocations'));
const AdminSupportDesk = lazy(() => import('@/components/AdminSupportDesk'));
const AdminCrm = lazy(() => import('@/components/AdminCrm'));
const AdminLeads = lazy(() => import('@/components/AdminLeads'));
const AdminSalesStats = lazy(() => import('@/components/AdminSalesStats'));
const AdminShopRules = lazy(() => import('@/components/AdminShopRules'));
const AdminShopHealth = lazy(() => import('@/components/AdminShopHealth'));
const AdminShops = lazy(() => import('@/components/AdminDashboard').then((m) => ({ default: m.AdminShops })));
const AdminShopDrafts = lazy(() => import('@/components/AdminShopDrafts'));
const AdminAccounts = lazy(() => import('@/components/AdminDashboard').then((m) => ({ default: m.AdminAccounts })));
const AdminReviews = lazy(() => import('@/components/AdminDashboard').then((m) => ({ default: m.AdminReviews })));
const AdminReviewSuggestions = lazy(() => import('@/components/AdminDashboard').then((m) => ({ default: m.AdminReviewSuggestions })));
const AdminPaymentHistory = lazy(() => import('@/components/AdminDashboard').then((m) => ({ default: m.AdminPaymentHistory })));
const AdminListings = lazy(() => import('@/components/AdminListings'));
const AdminPlans = lazy(() => import('@/components/AdminPlans'));
const AdminCoupons = lazy(() => import('@/components/AdminCoupons'));
const AdminNotices = lazy(() => import('@/components/AdminNotices'));
const AdminMarketingSummary = lazy(() => import('@/components/AdminMarketingSummary'));
const AdminPromotions = lazy(() => import('@/components/AdminPromotions'));
const AdminMarketingOrders = lazy(() => import('@/components/AdminMarketingOrders'));
const AdminCampaigns = lazy(() => import('@/components/AdminCampaigns'));
const AdminReferrals = lazy(() => import('@/components/AdminCoupons').then((m) => ({ default: m.AdminReferrals })));
const AdminBooks = lazy(() => import('@/components/AdminBooks'));
const AdminBookings = lazy(() => import('@/components/AdminBookings'));
const AdminBookingComms = lazy(() => import('@/components/AdminBookingComms'));
const AdminCustomers = lazy(() => import('@/components/AdminCustomers'));
const AdminNoShowObjections = lazy(() => import('@/components/AdminNoShowObjections'));
const AdminSafety = lazy(() => import('@/components/AdminSafety'));
const AdminIntegrations = lazy(() => import('@/components/AdminIntegrations'));
const AdminHelpVideos = lazy(() => import('@/components/AdminHelp').then((m) => ({ default: m.AdminHelpVideos })));
const AdminSupport = lazy(() => import('@/components/AdminHelp').then((m) => ({ default: m.AdminSupport })));
const AdminAreas = lazy(() => import('@/components/AdminContent').then((m) => ({ default: m.AdminAreas })));
const AdminBanners = lazy(() => import('@/components/AdminContent').then((m) => ({ default: m.AdminBanners })));
const AdminTermsVersion = lazy(() => import('@/components/AdminContent').then((m) => ({ default: m.AdminTermsVersion })));

export default function AdminPageGate() {
  return <RoleGate role="admin"><AdminPage /></RoleGate>;
}

type Tab = 'home' | 'shops' | 'crm' | 'payments' | 'books' | 'accounts' | 'bookings' | 'reviews' | 'help' | 'map' | 'marketing' | 'notices' | 'content' | 'integrations' | 'security';
// The sidebar groups (Admin 2.0 §4). A section shows only with one of its permissions; a group with none left is hidden.
const GROUPS: { label: string; tabs: { k: Tab; label: string; icon: string; perm?: PlatformPerm[] }[] }[] = [
  { label: 'نظرة عامة', tabs: [{ k: 'home', label: 'لوحة المعلومات', icon: 'chart', perm: ['stats'] }] },
  { label: 'إدارة المنصة', tabs: [
    { k: 'shops', label: 'المحلات', icon: 'store', perm: ['shops.read'] },
    { k: 'crm', label: 'متابعة المحلات', icon: 'phone', perm: ['shops.read'] },
    { k: 'accounts', label: 'المستخدمين', icon: 'users', perm: ['accounts.read'] },
    { k: 'bookings', label: 'الحجوزات', icon: 'calendar', perm: ['bookings.read'] },
    { k: 'reviews', label: 'التقييمات', icon: 'star', perm: ['moderation'] },
    { k: 'map', label: 'الخريطة', icon: 'map', perm: ['listings', 'shops.read'] },
  ] },
  { label: 'الإدارة المالية', tabs: [
    { k: 'payments', label: 'المدفوعات والباقات', icon: 'wallet', perm: ['payments', 'plans.read', 'coupons'] },
    { k: 'books', label: 'السيستم', icon: 'receipt', perm: ['books'] },
  ] },
  { label: 'التسويق والنمو', tabs: [
    { k: 'marketing', label: 'طلبات التسويق', icon: 'star', perm: ['coupons'] },
    { k: 'notices', label: 'الإشعارات', icon: 'bell', perm: ['platform'] },
    { k: 'content', label: 'المحتوى', icon: 'image', perm: ['shops.read', 'listings', 'platform'] },
  ] },
  { label: 'التشغيل والدعم', tabs: [{ k: 'help', label: 'خدمة العملاء', icon: 'chat', perm: ['shops.edit', 'support.tickets'] }] },
  { label: 'إدارة النظام', tabs: [
    { k: 'integrations', label: 'التكاملات', icon: 'gear', perm: ['platform'] },
    { k: 'security', label: 'الأمان والفريق', icon: 'lock' },
  ] },
];
const TABS = GROUPS.flatMap((g) => g.tabs);
const validDate = (v: string | null) => v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';

/**
 * The admin panel, on the real database, in tabs:
 *  الرئيسية: the numbers and what needs action now (payments to confirm, shops waiting to be activated)
 *  المحلات: pending shops + every shop with its usage · المدفوعات: payments, history, plans and prices
 *  الحسابات: deleting barber accounts · التقييمات · المساعدة: support contacts, tickets and videos · الخريطة: map listings.
 * The open tab is kept in the address (#shops) so a refresh stays on it.
 */
function AdminPage() {
  const t = useT();
  const tr = useT();
  const { signOut } = useSession();
  const router = useRouter();
  const [tab, setTabRaw] = useState<Tab>('home');
  const [view, setView] = useState('');
  const [dates, setDates] = useState({ from: '', to: '' });
  const [revision, setRevision] = useState(0);
  const refreshCounts = useCallback(() => setRevision(n => n + 1), []);
  // my platform role and the 2FA state of this session (undefined = loading)
  const [me, setMe] = useState<PlatformMe | null | undefined>(undefined);
  const reload = useCallback(() => { if (sbAvailable) void platformMe().then(setMe).catch(() => setMe(null)); else setMe(null); }, []);
  useEffect(() => { reload(); }, [reload]);
  const tabs = TABS.filter((t) => !t.perm || t.perm.some((p) => can(me ?? null, p)));
  const allowed = (x: { perm?: PlatformPerm[] }) => !x.perm || x.perm.some((p) => can(me ?? null, p));
  // what waits for a decision, as a number next to its section (from the same numbers as the home page)
  const [waiting, setWaiting] = useState<Partial<Record<Tab, number>>>({});
  useEffect(() => {
    if (!me?.aal_ok || !can(me, 'stats')) return;
    void call<{ shops_pending: number; payments_waiting: number }>('admin_stats', { p_days: 1 })
      .then((x) => setWaiting({ shops: x.shops_pending, payments: x.payments_waiting }))
      .catch(() => setWaiting({ shops: -1, payments: -1 }));   // shown as «!»: the counts did not load
  }, [me, tab, revision]);
  // the sidebar can shrink to icons; the choice stays on this device
  const [mini, setMini] = useState(false);
  useEffect(() => { setMini(localStorage.getItem('admin-nav-mini') === '1'); }, []);
  const toggleMini = () => setMini((m) => { localStorage.setItem('admin-nav-mini', m ? '0' : '1'); return !m; });
  // the tab follows the address: on open, and when #shops etc. changes (back button, a link)
  useEffect(() => {
    const read = () => {
      const [raw, query] = location.hash.slice(1).split('?');
      const h = (raw || 'home') as Tab;
      if (TABS.some((t) => t.k === h)) {
        setTabRaw(h);
        const params = new URLSearchParams(query);
        setView(params.get('view') ?? '');
        setDates({ from: validDate(params.get('from')), to: validDate(params.get('to')) });
        window.scrollTo({ top: 0 });
      }
    };
    read();
    window.addEventListener('hashchange', read);
    window.addEventListener('popstate', read);
    return () => { window.removeEventListener('hashchange', read); window.removeEventListener('popstate', read); };
  }, []);
  useEffect(() => { if (me && !tabs.some((t) => t.k === tab)) setTabRaw(tabs[0]?.k ?? 'security'); }, [me, tab, tabs]);
  const main = useRef<HTMLElement>(null);
  useSlide(main, tab, tabs.findIndex((x) => x.k === tab));
  // on a phone the tabs are one scrolling row: keep the open one in sight
  useEffect(() => { document.querySelector('.admin-tabs .tool-tab.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [me, tab]);
  // the shop side panel opens from the search box or from a shop card («التفاصيل»), over any section
  const [detailShop, setDetailShop] = useState<string | null>(null);
  useEffect(() => {
    const open = (e: Event) => setDetailShop((e as CustomEvent<string>).detail);
    window.addEventListener('admin-shop-detail', open);
    return () => window.removeEventListener('admin-shop-detail', open);
  }, []);
  const SEARCH_TAB: Record<SearchGo['kind'], Tab> = { shop: 'shops', person: 'accounts', booking: 'bookings', payment: 'payments', ticket: 'help' };
  const onSearch = (to: SearchGo) => { if (to.kind === 'shop') setDetailShop(to.id); else setTab(SEARCH_TAB[to.kind]); };
  const setTab = (t: Tab) => { setTabRaw(t); setView(''); setDates({ from: '', to: '' }); if (location.hash !== `#${t}`) history.pushState(null, '', `#${t}`); window.scrollTo({ top: 0 }); };
  return (
    <div className="dash admin-dash">
      <header className="dash-top">
        <div className="dash-inner admin-wide">
          <div className="dash-head">
            <HomeLogo sub={t('لوحة الإدارة')} />
            {me?.aal_ok && <AdminSearch onGo={onSearch} />}
            <span className="row"><HeaderTools /><button className="btn sm ghost" onClick={async () => { if (sbAvailable) await sb().auth.signOut().catch(() => {}); signOut(); router.replace('/admin/login'); }}>{t('خروج')}</button></span>
          </div>
        </div>
      </header>
      <main ref={main} id="main" tabIndex={-1} className={`dash-inner dash-body admin-main${mini ? ' mini' : ''}`}>
        <nav className="tool-tabs admin-tabs" aria-label={t('أقسام الإدارة')}>
          {me?.aal_ok && <>
            {GROUPS.map((g) => g.tabs.some(allowed) && <div key={g.label} className="admin-group">
              <span className="admin-group-h">{tr(g.label)}</span>
              {g.tabs.filter(allowed).map((x) => (
                <button key={x.k} type="button" aria-current={tab === x.k ? 'page' : undefined} title={tr(x.label)} className={`tool-tab${tab === x.k ? ' on' : ''}`} onClick={() => setTab(x.k)}>
                  <Icon name={x.icon} size={18} /><span className="admin-tab-l">{tr(x.label)}</span>
                  {waiting[x.k] === -1 ? <span className="admin-count" title={tr('ماقدرناش نحمّل العدد')} aria-label={tr('ماقدرناش نحمّل العدد')}>!</span>
                    : !!waiting[x.k] && <span className="admin-count num" aria-label={tr('{n} مستني', { n: String(waiting[x.k]) })}>{waiting[x.k]}</span>}
                </button>
              ))}
            </div>)}
            <button type="button" className="tool-tab admin-mini-btn" onClick={toggleMini} aria-pressed={mini} title={tr(mini ? 'كبّر القايمة' : 'صغّر القايمة')}>
              <Icon name="chevron" size={18} /><span className="admin-tab-l">{tr(mini ? 'كبّر القايمة' : 'صغّر القايمة')}</span>
            </button>
          </>}
        </nav>
        <h1 className="sr-only">{tr(tabs.find((x) => x.k === tab)?.label ?? 'لوحة الإدارة')}</h1>
        {me === null && <p className="muted">{t('الحساب ده مالوش دور في الإدارة.')}</p>}
        {me && !me.aal_ok && <MfaCode title={t('ادخل كود التحقق بخطوتين')} onDone={reload} />}
        {me?.aal_ok && <Suspense fallback={<Loading />}>
          {tab === 'home' && can(me, 'stats') && (<AdminOps><AdminAlerts />{can(me, 'payments') && <AdminPayments home />}{can(me, 'shops.read') && <AdminPendingShops home />}<AdminStats canPayments={can(me, 'payments')} canShops={can(me, 'shops.read')} canAccounts={can(me, 'accounts.read')} canBookings={can(me, 'bookings.read')} canBooks={can(me, 'books')} canSales={can(me, 'shops.edit')} />{can(me, 'coupons') && <AdminMarketingSummary />}</AdminOps>)}
          {tab === 'shops' && can(me, 'shops.read') && (view === 'pending' ? <><a className="btn sm ghost" href="#shops">{t('كل المحلات')}</a><AdminPendingShops /></> : <>{!view && <><AdminPendingShops /><AdminShopDrafts canEdit={can(me, 'shops.assist')} canPlans={can(me, 'plans.edit')} /></>}{view && <a className="btn sm ghost" href="#shops">{t('كل المحلات')}</a>}<AdminShops key={view + dates.from + dates.to} initialFilter={view} from={dates.from} to={dates.to} canFeature={can(me, 'listings')}
            canEdit={can(me, 'shops.edit')} canSupport={can(me, 'support.tickets')} canPlans={can(me, 'plans.edit')} canMoney={can(me, 'payments')} canPurge={can(me, 'accounts.delete')} /></>)}
          {tab === 'payments' && (view === 'waiting' && can(me, 'payments') ? <>
            <div className="row wrap"><a className="btn sm ghost" href="#home">{t('لوحة المعلومات')}</a><a className="btn sm ghost" href="#payments">{t('المدفوعات والباقات')}</a></div>
            <AdminPayments key="review" reviewOnly onChanged={refreshCounts} />
          </> : <>
            {can(me, 'payments') && (view === 'month-paid' || view === 'period-paid' ? <><a className="btn sm ghost" href="#payments">{t('المدفوعات والباقات')}</a><AdminPaymentHistory key={view + dates.from + dates.to} monthPaid={view === 'month-paid'} paidFrom={view === 'period-paid' ? dates.from : ''} paidTo={view === 'period-paid' ? dates.to : ''} /></> : <><AdminPromotions payments /><AdminPayments onChanged={refreshCounts} /><AdminPaymentHistory /></>)}
            {!view && can(me, 'plans.read') && <AdminPlans />}
            {!view && can(me, 'coupons') && <><AdminCoupons /><AdminCampaigns /><AdminReferrals /></>}
          </>)}
          {tab === 'crm' && can(me, 'shops.read') && (view === 'rules' || view === 'health' ? <><a className="btn sm ghost" href="#crm">{t('متابعة المحلات')}</a>{view === 'rules' ? <AdminShopRules /> : <AdminShopHealth />}</> : (view === 'leads' || view === 'sales') && can(me, 'shops.edit')
            ? <><a className="btn sm ghost" href="#crm">{t('متابعة المحلات')}</a>{view === 'sales' ? <AdminSalesStats /> : <AdminLeads />}</> : <AdminCrm canEdit={can(me, 'shops.edit')} canAssist={can(me, 'shops.assist')} />)}
          {tab === 'books' && can(me, 'books') && <AdminBooks />}
          {tab === 'accounts' && can(me, 'accounts.read') && <><AdminCustomers canSuspend={can(me, 'accounts.delete')} /><AdminAccounts canSuspend={can(me, 'accounts.delete')} /></>}
          {tab === 'bookings' && can(me, 'bookings.read') && <>{view && <a className="btn sm ghost" href="#bookings">{t('الحجوزات')}</a>}{!view && <AdminNoShowObjections canDecide={can(me, 'moderation')} />}<AdminBookings key={view + dates.from + dates.to} initialView={view} from={dates.from} to={dates.to} canCancel={can(me, 'shops.edit')} />{!view && <AdminBookingComms canEdit={can(me, 'shops.edit')} />}</>}
          {tab === 'reviews' && <><AdminSafety /><AdminReviews />{can(me, 'shops.edit') && <AdminReviewSuggestions />}</>}
          {tab === 'help' && <>
            {can(me, 'support.tickets') && <AdminSupportDesk />}
            {can(me, 'shops.edit') && <><AdminSupport /><AdminHelpVideos /></>}
          </>}
          {tab === 'map' && <>{can(me, 'shops.read') && <><AdminGeo /><AdminCustomerAreas /><AdminShopLocations canEdit={can(me, 'shops.edit')} /></>}{can(me, 'listings') && <AdminListings />}</>}
          {tab === 'marketing' && can(me, 'coupons') && <><AdminPromotions /><AdminMarketingOrders canPrices={can(me, 'plans.edit')} /></>}
          {tab === 'notices' && can(me, 'platform') && <AdminNotices />}
          {tab === 'content' && <>
            {can(me, 'listings') && <AdminBanners />}
            {can(me, 'shops.read') && <AdminAreas canEdit={can(me, 'shops.edit')} />}
            {can(me, 'platform') && <AdminTermsVersion />}
          </>}
          {tab === 'integrations' && can(me, 'platform') && <AdminIntegrations />}
          {tab === 'security' && <AdminSecurity me={me} reload={reload} />}
        </Suspense>}
      </main>
      {me?.aal_ok && <Assistant role="admin" />}
      {detailShop && me?.aal_ok && <Suspense fallback={null}><AdminShopDetail shop={detailShop} onClose={() => setDetailShop(null)} /></Suspense>}
    </div>
  );
}
