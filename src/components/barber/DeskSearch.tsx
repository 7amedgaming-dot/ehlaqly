'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';

type Found = {
  customers: { id: string; name: string; phone: string | null }[];
  services: { key: string; name: string }[];
  items: { id: string; name: string; kind: 'product' | 'drink'; price: number }[];
  invoices: { id: string; no: number; total: number; customer_name: string; voided: boolean }[];
  bookings: { id: string; no: number; name: string; status: string }[];
};

/**
 * The desk-wide search (R12.2), shown under the search box of «المزيد» (MoreList): the shop's customers,
 * services, products, invoices and live bookings (shop_search; each part only when the role may open it).
 * The sections themselves are filtered by MoreList; their order is the person's own («رتّب القائمة»).
 */
export default function DeskSearch({ shopId, q, onGo }: { shopId: string; q: string; onGo: (k: string) => void }) {
  const t = useT();
  const [found, setFound] = useState<Found | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const s = q.trim();
    setFound(null);
    setErr(null);
    if (s.length < 2) return;
    let current = true;
    const h = setTimeout(() => void call<Found>('shop_search', { p_shop: shopId, p_q: s })
      .then(f => { if (current) setFound(f); })
      .catch(e => { if (current) setErr((e as Error).message); }), 250);
    return () => { current = false; clearTimeout(h); };
  }, [q, shopId]);
  const row = (key: string, label: string, go: string) => <button key={key} type="button" className="set-row more-row" onClick={() => onGo(go)}><span className="row"><b>{label}</b></span><Icon name="chevron" size={18} /></button>;
  if (err) return <p className="err" role="alert">{err}</p>;
  if (!found) return null;
  const any = Object.values(found).some((x) => x.length);
  return (
    <section className="set-group more-list" aria-live="polite" aria-label={t('دوّر في المحل')}>
      {!any && <div className="set-row"><span className="muted">{t('مفيش نتايج.')}</span></div>}
      {found.customers.map((c) => row(`c${c.id}`, `${c.name || t('زبون')}${c.phone ? ` · ${c.phone}` : ''}`, 'customers'))}
      {found.bookings.map((b) => row(`b${b.id}`, `#${b.no} · ${b.name}`, 'queue'))}
      {found.invoices.map((r) => row(`r${r.id}`, `${t('فاتورة')} #${r.no} · ${r.total}${r.customer_name ? ` · ${r.customer_name}` : ''}`, 'invoices'))}
      {found.services.map((x) => row(`s${x.key}`, x.name, 'services'))}
      {found.items.map((x) => row(`i${x.id}`, `${x.name} · ${x.price}`, x.kind === 'drink' ? 'drinks' : 'products'))}
    </section>
  );
}
