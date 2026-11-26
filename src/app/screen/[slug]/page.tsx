'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import QRCode from 'qrcode';
import { call } from '@/lib/sb';
import { SITE } from '@/lib/site';
import { usePoll } from '@/lib/poll';

type Shop = { id: string; name: string; slug: string; is_open: boolean };
type State = { chairs: { id: string; barber: string; status: string }[]; queue: { id: string; no: number; start_min: number }[] };
const STATUS: Record<string, string> = { busy: 'بيحلق', free: 'فاضي', waiting: 'مستني زبون', off: 'استراحة' };

/**
 * The shop's TV / tablet screen: chairs, the next numbers in line, and a QR to book. No names or phones
 * (public data only). Refreshes every 10 seconds while on screen.
 */
export default function ShopScreen() {
  const { slug } = useParams<{ slug: string }>();
  const [shop, setShop] = useState<Shop | null | undefined>(undefined);
  const [st, setSt] = useState<State | null>(null);
  const [qr, setQr] = useState('');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    void call<Shop | null>('shop_public', { p_slug: slug }).then(setShop).catch(() => setShop(null));
    void QRCode.toString(`${SITE}/s/${slug}?r=1`, { type: 'svg', margin: 1, color: { dark: '#1D1B18', light: '#FFFFFF' } }).then(setQr);
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, [slug]);
  const load = useCallback(async () => { if (shop) setSt(await call<State | null>('shop_state', { p_shop: shop.id })); }, [shop]);
  usePoll(load, 10000, !!shop);

  if (shop === undefined) return <main className="screen"><div className="screen-msg">احلقلي</div></main>;
  if (!shop) return <main className="screen"><div className="screen-msg">المحل ده مش متاح دلوقتي.</div></main>;
  const next = (st?.queue ?? []).slice(0, 6);
  return (
    <main className="screen">
      <header className="screen-head">
        <b className="screen-name">{shop.name}</b>
        <span className={`screen-open${shop.is_open ? ' on' : ''}`}>{shop.is_open ? 'مفتوح' : 'مقفول'}</span>
        <span className="screen-clock num">{now.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</span>
      </header>
      <section className="screen-chairs">
        {(st?.chairs ?? []).map((c) => (
          <div key={c.id} className={`screen-chair ${c.status}`}><b>{c.barber}</b><span>{STATUS[c.status] ?? c.status}</span></div>
        ))}
      </section>
      <section className="screen-body">
        <div className="screen-queue">
          <h2>الدور</h2>
          {next.length ? next.map((q, i) => (
            <div key={q.id} className={`screen-q${i === 0 ? ' first' : ''}`}><b className="num">#{q.no}</b><span>{q.start_min <= 1 ? 'دلوقتي' : `بعد حوالي ${Math.ceil(q.start_min)} دقيقة`}</span></div>
          )) : <p className="screen-empty">مفيش دور دلوقتي. احجز وادخل على طول.</p>}
        </div>
        <div className="screen-qr">
          <div className="qr-img" dangerouslySetInnerHTML={{ __html: qr }} />
          <b>احجز دورك من موبايلك</b>
          <span>صوّر الكود · احلقلي</span>
        </div>
      </section>
    </main>
  );
}
