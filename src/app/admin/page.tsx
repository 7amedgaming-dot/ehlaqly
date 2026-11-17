'use client';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { logout } from '@/lib/actions';
import RoleGate from '@/components/RoleGate';
import AdminListings from '@/components/AdminListings';
import AdminPendingShops from '@/components/AdminPendingShops';
import AdminPayments from '@/components/AdminPayments';
import { AdminPaymentHistory, AdminReviews, AdminShops, AdminStats } from '@/components/AdminDashboard';
import { sb, sbAvailable } from '@/lib/sb';

export default function AdminPageGate() {
  return <RoleGate role="admin"><AdminPage /></RoleGate>;
}

/** The admin panel, all on the real database: numbers, payments, shops to activate, every shop, reviews, map listings. */
function AdminPage() {
  const { dispatch } = useApp();
  const router = useRouter();
  return (
    <div className="dash">
      <header className="dash-top">
        <div className="dash-inner">
          <div className="dash-head">
            <div className="brand">
              <span className="pole" aria-hidden="true" style={{ height: 32 }} />
              <div><div className="logo">احلقلي</div><span className="muted small">لوحة الإدارة</span></div>
            </div>
            <button className="btn sm ghost" onClick={async () => { if (sbAvailable) await sb().auth.signOut().catch(() => {}); dispatch((x) => logout(x)); router.replace('/admin/login'); }}>خروج</button>
          </div>
        </div>
      </header>
      <main className="dash-inner dash-body">
        <AdminStats />
        <AdminPayments />
        <AdminPendingShops />
        <AdminShops />
        <AdminReviews />
        <AdminPaymentHistory />
        <AdminListings />
      </main>
    </div>
  );
}
