'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { distKm, estimate, shopBySlug, travelMin } from '@/lib/queue';
import { book, hasActiveTicket } from '@/lib/actions';
import { SERVICES, offered, priceOf } from '@/lib/catalog';
import { clock, fmtMin, shopStatus, waitText } from '@/lib/format';
import type { ServiceKey, TravelMode } from '@/lib/types';
import { IconBell } from '@/components/icons';

export default function ShopPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { s, now, dispatch } = useApp();
  const [svc, setSvc] = useState<ServiceKey>('hair');
  const [pref, setPref] = useState<number | null>(null);
  const [mode, setMode] = useState<TravelMode>('walk');
  const [error, setError] = useState<string | null>(null);

  const shop = shopBySlug(s, slug);
  if (shop && !offered(shop).includes(svc)) setSvc(offered(shop)[0] ?? 'hair');
  if (!shop) return <div className="c-pad"><div className="empty">المحل ده مش موجود.<Link className="btn sm" href="/">رجوع للرئيسية</Link></div></div>;

  const { avail } = estimate(s, shop, now);
  const st = shopStatus(s, shop, now);
  const prefOk = pref != null && isFinite(avail[pref]) ? pref : null;
  const anyWait = avail.length ? Math.min(...avail) : Infinity;
  const est = prefOk != null ? avail[prefOk] : anyWait;
  const tr = travelMin(s, shop, mode);
  const busyTicket = hasActiveTicket(s);
  const lowWallet = s.me.wallet < shop.depositAmount;

  const onBook = async () => {
    setError(null);
    if (!s.me.loggedIn) { router.push(`/login?next=/s/${shop.slug}`); return; }
    const err = dispatch((st2, r) => book(st2, r, { shopId: shop.id, service: svc, pref: prefOk, mode }));
    if (err) { setError(err); return; }
    if ('Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch { /* ignore */ }
    }
    router.push('/ticket');
  };

  return (
    <div className="c-pad">
      <Link href="/" className="small font-semibold" style={{ color: 'var(--accent)' }}>→ رجوع</Link>
      <div className="grid gap-1">
        <h1 className="title">{shop.name}</h1>
        <span className="muted">{shop.area} · {distKm(s.me.location, shop)} كم · ★ {shop.rating.toFixed(1)} ({shop.reviewsCount} تقييم)</span>
        <span className="muted small">مفتوح {shop.hours}</span>
        {shop.offer && <span className="offer">عرض: {shop.offer}</span>}
      </div>

      <div className="card grid gap-2">
        <div className="between"><h2 className="h4">الكراسي دلوقتي</h2><span className={`pill ${st.cls}`}>{st.txt}</span></div>
        {shop.chairs.map((c, i) => {
          const [cls, t] =
            c.status === 'busy' ? ['busy', `بيحلق · باقي ${fmtMin(((c.endsAt ?? now) - now) / 60000)}`]
            : c.status === 'free' ? ['ok', 'فاضي دلوقتي']
            : c.status === 'waiting' ? ['warn', 'مستني زبون جاي']
            : ['off', 'استراحة'];
          return (
            <div key={i} className="row small">
              <span className={`seat ${c.status}`} />
              <b className="min-w-16">{c.barber}</b>
              <span className={`pill ${cls}`}>{t}</span>
            </div>
          );
        })}
        <span className="muted small">{shop.queue.length} مستنيين في الدور</span>
      </div>

      <h2 className="h4">عايز تعمل إيه؟</h2>
      <div className="svc-grid">
        {offered(shop).map((k) => (
          <button key={k} className={`svc${svc === k ? ' on' : ''}`} onClick={() => setSvc(k)} aria-pressed={svc === k}>
            <b>{SERVICES[k].name}</b>
            <span className="num">{SERVICES[k].durationMin} د · {priceOf(shop, k)} ج.م</span>
          </button>
        ))}
      </div>

      <h2 className="h4">مع مين؟</h2>
      <div className="chips">
        <button className={`chip${prefOk == null ? ' on' : ''}`} onClick={() => setPref(null)}>أي حد فاضي · {waitText(anyWait)}</button>
        {shop.chairs.map((c, i) => (
          <button key={i} className={`chip${prefOk === i ? ' on' : ''}`} onClick={() => setPref(i)} disabled={!isFinite(avail[i])}>
            {c.barber} · {isFinite(avail[i]) ? waitText(avail[i]) : 'استراحة'}
          </button>
        ))}
      </div>

      <h2 className="h4">هتيجي إزاي؟</h2>
      <div className="chips">
        <button className={`chip${mode === 'walk' ? ' on' : ''}`} onClick={() => setMode('walk')}>مشي · {travelMin(s, shop, 'walk')} د</button>
        <button className={`chip${mode === 'car' ? ' on' : ''}`} onClick={() => setMode('car')}>عربية · {travelMin(s, shop, 'car')} د</button>
      </div>

      <div className="summary">
        <div className="sum-row"><span>رقم دورك</span><b className="num">#{shop.nextNo}</b></div>
        <div className="sum-row"><span>قدامك في الدور</span><b className="num">{shop.queue.length}</b></div>
        <div className="sum-row"><span>هتقعد على الكرسي</span><b className="num">{isFinite(est) ? `${waitText(est)} (الساعة ${clock(now + est * 60000)})` : '—'}</b></div>
        <div className="sum-row"><span>الحساب</span><b className="num">{priceOf(shop, svc)} ج.م</b></div>
        <div className="note"><IconBell /><span>هنبعتلك إشعار تتحرك لما يفضل {tr + 5} دقيقة على دورك (المشوار {tr} د + 5 احتياطي).</span></div>
        <div className="note warn"><span>عربون {shop.depositAmount} ج.م من محفظتك (رصيدك {s.me.wallet} ج.م)، بيتخصم من الحساب، وبيرجعلك لو لغيت قبل دورك بـ 15 دقيقة.</span></div>
        {error && <p className="err" role="alert">{error}</p>}
        {busyTicket
          ? <Link href="/ticket" className="btn ghost">عندك حجز شغال، شوفه</Link>
          : <button className="btn" onClick={onBook} disabled={!isFinite(est) || (s.me.loggedIn && lowWallet)}>
              {!s.me.loggedIn ? 'سجّل دخول واحجز دورك' : lowWallet ? 'رصيد المحفظة مش كفاية' : 'احجز دوري وادفع العربون'}
            </button>}
      </div>

      <h2 className="h4">آراء الزباين</h2>
      <div className="card grid gap-2">
        {shop.reviews.slice(0, 5).map((r, i) => (
          <div key={i} className="small" style={i ? { borderTop: '1px solid var(--line)', paddingTop: 8 } : undefined}>
            <b>{r.name}</b> <span style={{ color: '#E3A008' }}>{'★'.repeat(r.stars)}</span>
            {r.text && <div className="muted">{r.text}</div>}
            {r.tags?.length ? <div className="chips mt-1">{r.tags.map((t) => <span key={t} className="pill app">{t}</span>)}</div> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
