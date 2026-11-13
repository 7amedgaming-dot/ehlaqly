'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { logout } from '@/lib/actions';
import { dayLabel, egp } from '@/lib/format';

export default function AccountPage() {
  const { s, now, dispatch, reset } = useApp();
  const router = useRouter();
  const me = s.me;
  const v = me.visits % 10;
  const reliability = me.visits + me.missed ? Math.round((me.visits / (me.visits + me.missed)) * 100) : 100;
  return (
    <div className="c-pad">
      <div className="between">
        <h1 className="title">حسابي</h1>
        {me.loggedIn
          ? <button className="btn sm ghost" onClick={() => { dispatch((st) => logout(st)); router.push('/'); }}>تسجيل خروج</button>
          : <Link href="/login?as=customer&next=/account" className="btn sm">دخول</Link>}
      </div>
      {me.loggedIn && (
        <div className="card between">
          <div><b>{me.name}</b><div className="muted num" dir="ltr" style={{ textAlign: 'end' }}>{me.phone}</div></div>
          <span className={`pill ${me.phoneVerified ? 'ok' : 'warn'}`}>{me.phoneVerified ? 'الرقم متأكد ✓' : 'الرقم لسه متأكدش'}</span>
        </div>
      )}

      <div className="acc-card">
        <span>نقاطك</span>
        <span className="count num">{me.points}</span>
        <span>{v} من 10 حلاقات · الحلاقة العاشرة ببلاش</span>
        <div className="bar"><i style={{ width: `${v * 10}%` }} /></div>
      </div>

      <div className="card grid gap-1">
        <div className="sum-row"><span>رصيد محفظة احلقلي</span><b className="num">{egp(me.wallet)}</b></div>
        <span className="muted small">العربون بيتخصم من هنا، والمبالغ اللي بترجع بتنزل هنا.</span>
      </div>

      <div className="card grid gap-1">
        <div className="sum-row"><span>التزامك بالمواعيد</span><b className="num">{reliability}%</b></div>
        <span className="muted small">لو نزل عن 80% هيبقى العربون إجباري في كل حجز.</span>
      </div>

      <div className="card">
        <h2 className="h4 mb-1">حلاقاتك اللي فاتت</h2>
        {me.history.slice(0, 8).map((h, i) => (
          <div key={i} className="hist">
            <div><b>{h.shop}</b><div className="muted">{h.service} · {dayLabel(h.at, now)}</div></div>
            <div style={{ textAlign: 'end' }}><b className="num">{egp(h.price)}</b><div style={{ color: '#E3A008' }}>{'★'.repeat(h.stars || 0)}</div></div>
          </div>
        ))}
      </div>

      <div className="card grid gap-2">
        <h2 className="h4">بيانات التجربة</h2>
        <span className="muted small">كل البيانات هنا تجريبية ومحفوظة على الجهاز ده بس.</span>
        <button className="btn sm ghost" onClick={reset}>ابدأ التجربة من الأول</button>
      </div>
    </div>
  );
}
