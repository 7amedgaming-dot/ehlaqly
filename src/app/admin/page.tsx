'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { useRouter } from 'next/navigation';
import { adminSetFx, adminSetVerified, logout } from '@/lib/actions';
import RoleGate from '@/components/RoleGate';
import AdminListings from '@/components/AdminListings';
import AdminPendingShops from '@/components/AdminPendingShops';
import AdminPayments from '@/components/AdminPayments';
import { sb, sbAvailable } from '@/lib/sb';
import { isConfirmed, saleTotal } from '@/lib/catalog';
import { fxOf } from '@/lib/billing';
import { egp, shopStatus } from '@/lib/format';

export default function AdminPageGate() {
  return <RoleGate role="admin"><AdminPage /></RoleGate>;
}

function AdminPage() {
  const { s, now, dispatch, reset } = useApp();
  const router = useRouter();
  const [confirmReset, setConfirmReset] = useState(false);
  const day = s.sales.filter((x) => now - x.at < 86400000);
  const gmv = day.reduce((a, x) => a + (isConfirmed(x) ? saleTotal(x) : 0), 0);
  const fx = fxOf(s);
  const [rate, setRate] = useState(String(fx.egpPerUsd));
  const [fxMsg, setFxMsg] = useState<string | null>(null);
  const tickets = Object.values(s.tickets).filter((t) => now - t.createdAt < 86400000);
  const appBookings = tickets.filter((t) => t.source !== 'walk_in').length;
  const noShows = tickets.filter((t) => t.status === 'no_show').length;
  const finished = tickets.filter((t) => t.status === 'paid' || t.status === 'done').length;

  return (
    <div className="dash">
      <header className="dash-top">
        <div className="dash-inner">
          <div className="dash-head">
            <div className="brand">
              <span className="pole" aria-hidden="true" style={{ height: 32 }} />
              <div><div className="logo" style={{ color: 'var(--accent)' }}>احلقلي</div><span className="muted small">لوحة الإدارة</span></div>
            </div>
            <button className="btn sm ghost" onClick={async () => { if (sbAvailable) await sb().auth.signOut().catch(() => {}); dispatch((x) => logout(x)); router.replace('/admin/login'); }}>خروج</button>
          </div>
          <div className="kpis">
            <div><span>مبيعات النهاردة (كل المحلات)</span><b className="num">{egp(gmv)}</b></div>
            <div><span>حجوزات أبليكيشن و QR</span><b className="num">{appBookings}</b></div>
            <div><span>نسبة الغياب</span><b className="num">{finished + noShows ? Math.round((noShows / (finished + noShows)) * 100) : 0}%</b></div>
            <div><span>محلات شغالة</span><b className="num">{s.shops.filter((x) => x.verified && x.isOpen).length} / {s.shops.length}</b></div>
          </div>
        </div>
      </header>
      <main className="dash-inner dash-body">
        <AdminPayments />
        <AdminPendingShops />
        <AdminListings />
        <div className="card">
          <h2 className="h4 mb-2">المحلات</h2>
          <div className="tbl-wrap"><table>
            <thead><tr><th>المحل</th><th>المنطقة</th><th>الكراسي</th><th>الحالة</th><th>الدور</th><th>التقييم</th><th>مبيعات النهاردة</th><th>موثّق</th></tr></thead>
            <tbody>
              {s.shops.map((sh) => {
                const st = shopStatus(s, sh, now);
                const rev = day.filter((x) => x.shopId === sh.id).reduce((a, x) => a + (isConfirmed(x) ? saleTotal(x) : 0), 0);
                return (
                  <tr key={sh.id}>
                    <td><b>{sh.name}</b>{!sh.verified && <> <span className="pill warn">تحت المراجعة</span></>}</td>
                    <td>{sh.area}</td>
                    <td className="num">{sh.chairs.length}</td>
                    <td><span className={`pill ${st.cls}`}>{st.txt}</span></td>
                    <td className="num">{sh.queue.length}</td>
                    <td className="num">★ {sh.rating.toFixed(1)} ({sh.reviewsCount})</td>
                    <td className="num">{egp(rev)}</td>
                    <td>
                      <button className="switch" role="switch" aria-checked={sh.verified} onClick={() => dispatch((x) => adminSetVerified(x, sh.id, !sh.verified))}>
                        <i />{sh.verified ? 'ظاهر للزباين' : 'مخفي'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
          <p className="muted small mt-2">المحل اللي مش موثّق مش بيظهر في تطبيق الزبون. التوثيق الحقيقي (بطاقة، سجل تجاري، صور المحل) بييجي مع قاعدة البيانات.</p>
        </div>

        <div className="card grid gap-2">
          <h2 className="h4">سعر الدولار للاشتراكات</h2>
          <span className="muted small">بيتحسب بيه المقابل بالجنيه في الفواتير الجديدة، وكل فاتورة بتحفظ السعر وتاريخه. الحالي: {fx.egpPerUsd} ج.م {fx.demo ? '(سعر تجريبي)' : `بتاريخ ${new Date(fx.date).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo' })}`}</span>
          <div className="row">
            <input className="input num" dir="ltr" inputMode="decimal" style={{ width: 120 }} value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, '').slice(0, 7))} aria-label="سعر الدولار بالجنيه" />
            <button className="btn sm" onClick={() => setFxMsg(dispatch((x, r) => adminSetFx(x, r, Number(rate))) ?? 'اتحفظ.')}>احفظ السعر</button>
            {fxMsg && <span className="small" role="status">{fxMsg}</span>}
          </div>
        </div>

        <div className="card grid gap-2">
          <h2 className="h4">بيانات التجربة</h2>
          <span className="muted small">البيانات دي تجريبية ومحفوظة في المتصفح ده بس. لو رجّعتها، كل الحجوزات والمبيعات هترجع لأول التجربة.</span>
          {confirmReset ? (
            <div className="row">
              <button className="btn sm danger" onClick={() => { reset(); setConfirmReset(false); }}>أيوه، رجّع البيانات</button>
              <button className="btn sm ghost" onClick={() => setConfirmReset(false)}>لا</button>
            </div>
          ) : <button className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setConfirmReset(true)}>رجّع بيانات التجربة لأولها</button>}
        </div>
      </main>
    </div>
  );
}
