'use client';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import RoleGate from '@/components/RoleGate';
import AdminListings from '@/components/AdminListings';
import AdminPendingShops from '@/components/AdminPendingShops';
import AdminPayments from '@/components/AdminPayments';
import AdminPlans from '@/components/AdminPlans';
import { AdminAccounts, AdminPaymentHistory, AdminReviews, AdminShops, AdminStats } from '@/components/AdminDashboard';
import { sb, sbAvailable } from '@/lib/sb';
import HomeLogo from '@/components/HomeLogo';
import HeaderTools from '@/components/HeaderTools';

export default function AdminPageGate() {
  return <RoleGate role="admin"><AdminPage /></RoleGate>;
}

/** The admin panel, all on the real database: numbers, payments, shops to activate, every shop, reviews, deleting barber accounts, map listings. */
function AdminPage() {
  const { signOut } = useSession();
  const router = useRouter();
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
        <AdminStats />
        <AdminPayments />
        <AdminPlans />
        <AdminPendingShops />
        <AdminShops />
        <AdminAccounts />
        <AdminReviews />
        <AdminPaymentHistory />
        <AdminListings />
      </main>
    </div>
  );
}
