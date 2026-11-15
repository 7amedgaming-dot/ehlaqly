'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { logout, setReminder, toggleFavorite, visitsAt } from '@/lib/actions';
import { dayLabel, egp } from '@/lib/format';
import Icon from '@/components/Icon';

export default function AccountPage() {
  const { s, now, dispatch, reset } = useApp();
  const router = useRouter();
  const me = s.me;
  const loyal = s.shops.filter((sh) => sh.loyalty10 && visitsAt(s, sh) > 0);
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
        <span>حلاقاتك مع احلقلي</span>
        <span className="count num">{me.visits}</span>
        <span>الأبليكيشن ببلاش، وبتدفع للحلاق على طول.</span>
      </div>

      {loyal.length > 0 && (
        <div className="card grid gap-2">
          <h2 className="h4">الحلاقة العاشرة ببلاش</h2>
          {loyal.map((sh) => {
            const n = visitsAt(s, sh) % 10;
            return (
              <div key={sh.id} className="grid gap-1">
                <div className="sum-row"><b>{sh.name}</b><span className="num">{n === 9 ? 'الجاية ببلاش!' : `${n} من 10`}</span></div>
                <div className="bar"><i style={{ width: `${n * 10}%` }} /></div>
              </div>
            );
          })}
        </div>
      )}

      <div className="card grid gap-1">
        <div className="sum-row"><span>التزامك بالمواعيد</span><b className="num">{reliability}%</b></div>
        <span className="muted small">كل ما تيجي في معادك، الحلاقين بيثقوا في حجزك أكتر.</span>
      </div>

      <div className="card grid gap-2">
        <h2 className="h4">حلاقيني</h2>
        {(me.favorites ?? []).length ? (me.favorites ?? []).map((id) => {
          const sh = s.shops.find((x) => x.id === id);
          if (!sh) return null;
          return (
            <div key={id} className="between">
              <Link href={`/s/${sh.slug}`} className="row"><Icon name="heart" size={18} className="fav-mark" /><b>{sh.name}</b></Link>
              <button className="btn sm ghost" onClick={() => dispatch((st) => toggleFavorite(st, id))}>شيله</button>
            </div>
          );
        }) : <span className="muted small">دوس على القلب في صفحة أي محل عشان يظهر هنا.</span>}
      </div>

      <div className="card grid gap-2">
        <div className="between">
          <h2 className="h4">فكّرني أحلق</h2>
          {me.reminderAt != null && <span className="pill ok">{dayLabel(me.reminderAt, now)}</span>}
        </div>
        <div className="chips">
          {[14, 21, 30].map((d) => <button key={d} className="chip" onClick={() => dispatch((st, r) => setReminder(st, r, d))}>بعد {d === 30 ? 'شهر' : d === 21 ? '3 أسابيع' : 'أسبوعين'}</button>)}
          {me.reminderAt != null && <button className="chip" onClick={() => dispatch((st, r) => setReminder(st, r, null))}>من غير تذكير</button>}
        </div>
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

      <nav className="row flex-wrap small muted" aria-label="روابط">
        <Link href="/terms" className="underline">الشروط</Link>
        <span>·</span>
        <Link href="/privacy" className="underline">سياسة الخصوصية</Link>
        <span>·</span>
        <Link href="/delete-account" className="underline">مسح الحساب</Link>
      </nav>
    </div>
  );
}
