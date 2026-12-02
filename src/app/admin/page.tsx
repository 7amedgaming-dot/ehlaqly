'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import RoleGate from '@/components/RoleGate';
import Icon from '@/components/Icon';
import AdminListings from '@/components/AdminListings';
import AdminPendingShops from '@/components/AdminPendingShops';
import AdminPayments from '@/components/AdminPayments';
import AdminPlans from '@/components/AdminPlans';
import AdminCoupons, { AdminReferrals } from '@/components/AdminCoupons';
import AdminBooks from '@/components/AdminBooks';
import AdminSafety from '@/components/AdminSafety';
import AdminFaq, { AdminSupport } from '@/components/AdminHelp';
import { AdminAccounts, AdminPaymentHistory, AdminReviews, AdminReviewSuggestions, AdminShops, AdminStats } from '@/components/AdminDashboard';
import { sb, sbAvailable } from '@/lib/sb';
import HomeLogo from '@/components/HomeLogo';
import HeaderTools from '@/components/HeaderTools';

export default function AdminPageGate() {
  return <RoleGate role="admin"><AdminPage /></RoleGate>;
}

type Tab = 'home' | 'shops' | 'payments' | 'books' | 'accounts' | 'reviews' | 'help' | 'map';
const TABS: { k: Tab; label: string; icon: string }[] = [
  { k: 'home', label: 'الرئيسية', icon: 'chart' },
  { k: 'shops', label: 'المحلات', icon: 'store' },
  { k: 'payments', label: 'المدفوعات', icon: 'wallet' },
  { k: 'books', label: 'الحسابات', icon: 'chart' },
  { k: 'accounts', label: 'المستخدمين', icon: 'users' },
  { k: 'reviews', label: 'التقييمات', icon: 'star' },
  { k: 'help', label: 'المساعدة', icon: 'chat' },
  { k: 'map', label: 'الخريطة', icon: 'map' },
];

/**
 * The admin panel, on the real database, in tabs:
 *  الرئيسية: the numbers and what needs action now (payments to confirm, shops waiting to be activated)
 *  المحلات: pending shops + every shop with its usage · المدفوعات: payments, history, plans and prices
 *  الحسابات: deleting barber accounts · التقييمات · المساعدة: support contacts and the FAQ bot · الخريطة: map listings.
 * The open tab is kept in the address (#shops) so a refresh stays on it.
 */
function AdminPage() {
  const { signOut } = useSession();
  const router = useRouter();
  const [tab, setTabRaw] = useState<Tab>('home');
  useEffect(() => {
    const h = location.hash.slice(1) as Tab;
    if (TABS.some((t) => t.k === h)) setTabRaw(h);
  }, []);
  const setTab = (t: Tab) => { setTabRaw(t); history.replaceState(null, '', `#${t}`); window.scrollTo({ top: 0 }); };
  return (
    <div className="dash">
      <header className="dash-top">
        <div className="dash-inner">
          <div className="dash-head">
            <HomeLogo sub="لوحة الإدارة" />
            <span className="row"><HeaderTools /><button className="btn sm ghost" onClick={async () => { if (sbAvailable) await sb().auth.signOut().catch(() => {}); signOut(); router.replace('/admin/login'); }}>خروج</button></span>
          </div>
        </div>
      </header>
      <main className="dash-inner dash-body">
        <nav className="tool-tabs admin-tabs" role="tablist" aria-label="أقسام الإدارة">
          {TABS.map((t) => (
            <button key={t.k} role="tab" aria-selected={tab === t.k} className={`tool-tab${tab === t.k ? ' on' : ''}`} onClick={() => setTab(t.k)}>
              <Icon name={t.icon} size={18} />{t.label}
            </button>
          ))}
        </nav>
        {tab === 'home' && (<><AdminStats /><AdminPayments /><AdminPendingShops /></>)}
        {tab === 'shops' && (<><AdminPendingShops /><AdminShops /></>)}
        {tab === 'payments' && (<><AdminPayments /><AdminPaymentHistory /><AdminPlans /><AdminCoupons /><AdminReferrals /></>)}
        {tab === 'books' && <AdminBooks />}
        {tab === 'accounts' && <AdminAccounts />}
        {tab === 'reviews' && <><AdminSafety /><AdminReviews /><AdminReviewSuggestions /></>}
        {tab === 'help' && <><AdminSupport /><AdminFaq /></>}
        {tab === 'map' && <AdminListings />}
      </main>
    </div>
  );
}
