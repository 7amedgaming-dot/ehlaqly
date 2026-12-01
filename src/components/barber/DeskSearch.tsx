'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';

type Tile = { k: string; label: string; icon: string };
type Found = {
  customers: { id: string; name: string; phone: string | null }[];
  services: { key: string; name: string }[];
  items: { id: string; name: string; kind: 'product' | 'drink'; price: number }[];
  invoices: { id: string; no: number; total: number; customer_name: string; voided: boolean }[];
  bookings: { id: string; no: number; name: string; status: string }[];
};

/**
 * «المزيد» with one search box for the whole desk (R12.2): the sections by name, and the shop's customers,
 * services, products, invoices and live bookings (shop_search; each part only when the role may open it).
 * Favourites: each person stars the sections they use most; they come first (desk_favorites).
 */
export default function DeskSearch({ shopId, tiles, onGo }: { shopId: string; tiles: Tile[]; onGo: (k: string) => void }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [favs, setFavs] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<string[]>('desk_favorites_get', { p_shop: shopId }).then(setFavs).catch(() => setFavs([])); }, [shopId]);
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setFound(null); return; }
    const h = setTimeout(() => void call<Found>('shop_search', { p_shop: shopId, p_q: s }).then((f) => { setFound(f); setErr(null); }).catch((e) => setErr((e as Error).message)), 250);
    return () => clearTimeout(h);
  }, [q, shopId]);
  const star = async (k: string) => {
    const next = favs.includes(k) ? favs.filter((x) => x !== k) : [...favs, k].slice(0, 8);
    setFavs(next);
    try { setFavs(await call<string[]>('desk_favorites_set', { p_shop: shopId, p_keys: next })); } catch (e) { setErr((e as Error).message); }
  };
  const s = q.trim().toLowerCase();
  const shown = s ? tiles.filter((m) => t(m.label).toLowerCase().includes(s) || m.label.includes(q.trim())) : tiles;
  const fav = tiles.filter((m) => favs.includes(m.k)).sort((a, b) => favs.indexOf(a.k) - favs.indexOf(b.k));
  const tile = (m: Tile) => (
    <div key={m.k} className="dash-tile" style={{ position: 'relative' }}>
      <button className="link-btn grid" style={{ justifyItems: 'center', gap: 6 }} onClick={() => onGo(m.k)}><Icon name={m.icon} size={26} /><span>{t(m.label)}</span></button>
      <button className="link-btn" style={{ position: 'absolute', insetInlineEnd: 6, top: 4 }} aria-pressed={favs.includes(m.k)}
        aria-label={t(favs.includes(m.k) ? 'شيله من المفضلة' : 'ضيفه للمفضلة')} onClick={() => void star(m.k)}>{favs.includes(m.k) ? '★' : '☆'}</button>
    </div>
  );
  const row = (key: string, label: string, go: string) => <button key={key} className="mg-row" onClick={() => onGo(go)}><span className="mg-main"><b>{label}</b></span></button>;
  const any = found && Object.values(found).some((x) => x.length);
  return (
    <div className="grid gap-3">
      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('دوّر على زبون، خدمة، منتج، فاتورة أو قسم')} aria-label={t('دوّر في المحل')} />
      {err && <p className="err" role="alert">{err}</p>}
      {found && (
        <section className="grid gap-2" aria-live="polite">
          {!any && <div className="empty">{t('مفيش نتايج.')}</div>}
          {found.customers.map((c) => row(`c${c.id}`, `${c.name || t('زبون')}${c.phone ? ` · ${c.phone}` : ''}`, 'customers'))}
          {found.bookings.map((b) => row(`b${b.id}`, `#${b.no} · ${b.name}`, 'queue'))}
          {found.invoices.map((r) => row(`r${r.id}`, `${t('فاتورة')} #${r.no} · ${r.total}${r.customer_name ? ` · ${r.customer_name}` : ''}`, 'invoices'))}
          {found.services.map((x) => row(`s${x.key}`, x.name, 'services'))}
          {found.items.map((x) => row(`i${x.id}`, `${x.name} · ${x.price}`, x.kind === 'drink' ? 'drinks' : 'products'))}
        </section>
      )}
      {!s && fav.length > 0 && (<><h3 className="desk-h"><Icon name="star" size={18} />{t('المفضلة')}</h3><div className="more-grid">{fav.map(tile)}</div></>)}
      <div className="more-grid">{shown.map(tile)}</div>
    </div>
  );
}
