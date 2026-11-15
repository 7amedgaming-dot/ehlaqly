'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import QRCode from 'qrcode';
import { useApp } from '@/lib/store';
import { estimate, shopBySlug } from '@/lib/queue';
import { clock, waitText } from '@/lib/format';
import { ticketLabel } from '@/lib/catalog';

/**
 * Shop screen: open it on a tablet or TV in the shop. Shows every chair, who is next,
 * and a QR code so people at the door can join the queue themselves.
 */
export default function ShopScreen() {
  const { slug } = useParams<{ slug: string }>();
  const { s, now } = useApp();
  const shop = shopBySlug(s, slug);
  const [qr, setQr] = useState('');

  useEffect(() => {
    QRCode.toDataURL(`${window.location.origin}/q/${slug}`, { width: 360, margin: 1 }).then(setQr).catch(() => setQr(''));
  }, [slug]);

  if (!shop) return <div className="tv"><div className="tv-empty">المحل ده مش موجود.</div></div>;
  const e = estimate(s, shop, now);
  const next = shop.queue.map((id) => s.tickets[id]).filter(Boolean).slice(0, 8);

  return (
    <div className="tv">
      <header className="tv-top">
        <div className="tv-brand"><span className="pole" aria-hidden="true" style={{ height: 40, width: 12 }} /><b>{shop.name}</b></div>
        <span className="tv-clock num">{clock(now)}</span>
      </header>

      <main className="tv-main">
        <section className="tv-chairs" aria-label="الكراسي">
          {shop.chairs.map((c, i) => {
            const t = c.ticketId ? s.tickets[c.ticketId] : undefined;
            return (
              <div key={i} className={`tv-chair ${c.status}`}>
                <span className="tv-barber">{c.barber}</span>
                <b className="tv-now num">
                  {c.status === 'busy' && t ? `#${t.no}` : c.status === 'waiting' && t ? `#${t.no}` : c.status === 'free' ? 'فاضي' : 'استراحة'}
                </b>
                <span className="tv-state">
                  {c.status === 'busy' ? `باقي ${Math.max(1, Math.ceil(((c.endsAt ?? now) - now) / 60000))} دقيقة`
                    : c.status === 'waiting' ? 'اتفضل على الكرسي' : c.status === 'free' ? 'اتفضل' : '—'}
                </span>
              </div>
            );
          })}
        </section>

        <section className="tv-queue" aria-label="الدور">
          <h2>اللي عليهم الدور</h2>
          {next.length ? (
            <ol>
              {next.map((t) => (
                <li key={t.id}>
                  <b className="num">#{t.no}</b>
                  <span>{ticketLabel(t)}</span>
                  <span className="num">{waitText(e.starts[t.id] ?? 0)}</span>
                </li>
              ))}
            </ol>
          ) : <p className="tv-empty">مفيش دور. اتفضل على طول!</p>}
        </section>

        <aside className="tv-qr">
          {qr ? <img src={qr} alt="كود QR لدخول الدور" /> : <div style={{ width: 220, height: 220 }} />}
          <b>صوّر الكود وادخل الدور</b>
          <span>من غير ما تستنى واقف · احلقلي</span>
        </aside>
      </main>
    </div>
  );
}
