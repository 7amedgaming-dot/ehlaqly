'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '@/lib/sb';
import { SERVICES, svcLabel } from '@/lib/catalog';
import Icon from '@/components/Icon';
import { useLive } from '@/lib/live';
import HomeChat from '@/components/HomeChat';
import { onlyDigits } from '@/lib/format';

type HomeReq = {
  id: string; area: string; for_whom: string; people: number; services: string[]; at: string; notes: string; status: string; km: number;
  my_offer: { id: string; price: number; note: string; status: string } | null; offers_count: number;
  customer: string | null; phone: string | null; address: string | null; lat: number | null; lng: number | null;
};
const FOR_LABEL: Record<string, string> = { adult: 'كبير', child: 'طفل', both: 'كبار وأطفال' };
const when = (iso: string) => new Date(iso).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
const svcNames = (k: string[]) => k.map((x) => svcLabel(x)).join(' + ');

/** «بروح البيوت» switch and how far (owner only). */
export function HomeServiceSetting({ shopId, on, radius, owner, onChange }: { shopId: string; on: boolean; radius: number; owner: boolean; onChange: () => void }) {
  const [r, setR] = useState(String(radius));   // text while typing (may be empty); a number 1..50 on save
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);   // «اتحفظ ✓» after a toggle that saves right away
  const km = (v: string) => Math.min(50, Math.max(1, Number(v) || 1));
  const save = (next: boolean, raw = r) => call('shop_set_home', { p_shop: shopId, p_on: next, p_radius: km(raw) }).then(() => { setSaved(true); setTimeout(() => setSaved(false), 2000); onChange(); }).catch((e) => setErr((e as Error).message));
  return (
    <div className="grid gap-2">
      <label className="opt-row"><input type="checkbox" checked={on} disabled={!owner} onChange={(e) => save(e.target.checked)} />
        <span><b>بروح البيوت</b><span className="muted small">هتوصلك طلبات «حلاق للبيت» القريبة وتبعت عرض سعرك.</span></span></label>
      {on && (
        <label className="price-row"><span>لحد كام كيلو؟</span>
          <input className="input num" dir="ltr" inputMode="numeric" value={r} disabled={!owner}
            onFocus={(e) => e.target.select()} onChange={(e) => setR(onlyDigits(e.target.value, 2))}
            onBlur={() => { setR(String(km(r))); save(true, r); }} /></label>
      )}
      {on && owner && <HomePrice shopId={shopId} />}
      {saved && <span className="small" role="status" style={{ color: 'var(--ok, #0a7)' }}>اتحفظ ✓</span>}
      {err && <p className="err small">{err}</p>}
    </div>
  );
}

/** Home-visit requests near the shop: send a price offer; when chosen, the address, phone and chat appear. */
export default function BarberHomeVisits({ shopId, enabled }: { shopId: string; enabled: boolean }) {
  const [list, setList] = useState<HomeReq[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const load = useCallback(async () => {
    try { setList(await call<HomeReq[]>('home_shop_requests', { p_shop: shopId })); }
    catch (e) { setMsg((e as Error).message); }
  }, [shopId]);
  useLive(load, [{ table: 'mine' }], 30000, enabled);
  useEffect(() => {
    const ids = list.filter((x) => x.status === 'open' && !x.my_offer).map((x) => x.id);
    const fresh = seen.current ? ids.filter((x) => !seen.current!.has(x)) : [];
    seen.current = new Set(ids);
    if (fresh.length && 'Notification' in window && Notification.permission === 'granted') {
      try { new Notification('طلب حلاقة في البيت', { body: 'ابعت عرض سعرك من «طلبات البيت».', icon: '/icon.svg', tag: 'ehlaqly-home' }); } catch { /* ignore */ }
    }
  }, [list]);

  if (!enabled) return <div className="empty">فعّل «بروح البيوت» من الإعدادات عشان توصلك طلبات الحلاقة في البيت.</div>;
  const booked = list.filter((x) => x.status === 'booked' || x.status === 'done');
  const open = list.filter((x) => x.status === 'open');
  return (
    <>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      {booked.map((x) => (
        <section key={x.id} className="card grid gap-2">
          <div className="between"><b>{when(x.at)}</b><span className="pill ok">{x.status === 'done' ? 'خلصت' : 'اختارك'}</span></div>
          <span className="small">{x.customer} · {FOR_LABEL[x.for_whom]} · {x.people > 1 ? `${x.people} أفراد` : 'فرد واحد'} · {svcNames(x.services)}</span>
          <span className="small"><Icon name="pin" size={14} /> {x.area}{x.address ? ` · ${x.address}` : ''}</span>
          {x.notes && <span className="muted small">«{x.notes}»</span>}
          <div className="actions two">
            {x.phone && <a className="btn" href={`tel:${x.phone}`}><Icon name="phone" size={18} />كلّم الزبون</a>}
            {x.lat != null && <a className="btn ghost" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}`}><Icon name="map" size={18} />الخريطة</a>}
          </div>
          <HomeChat requestId={x.id} other={x.customer ?? 'الزبون'} />
          {x.status === 'booked' && <button className="btn sm ghost" onClick={() => call('home_done', { p_request: x.id }).then(load).catch((e) => setMsg((e as Error).message))}>خلصت الحلاقة</button>}
        </section>
      ))}
      {open.length ? open.map((x) => <OfferCard key={x.id} x={x} shopId={shopId} onDone={load} />)
        : !booked.length && <div className="empty">مفيش طلبات حلاقة في البيت قريبة دلوقتي.</div>}
    </>
  );
}

/** «سعرك المعتاد للبيت» (U-1.7): set once, filled into every new offer. */
function HomePrice({ shopId }: { shopId: string }) {
  const [v, setV] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { void call<number | null>('shop_home_price_get', { p_shop: shopId }).then((p) => setV(p ? String(p) : '')).catch(() => {}); }, [shopId]);
  const save = () => call('shop_home_price_set', { p_shop: shopId, p_price: v ? Number(v) : null })
    .then(() => { setMsg('اتحفظ ✓'); setTimeout(() => setMsg(null), 2000); }).catch((e) => setMsg((e as Error).message));
  return (
    <label className="price-row"><span>سعرك المعتاد للبيت (ج)</span>
      <input className="input num" dir="ltr" inputMode="numeric" value={v} onFocus={(e) => e.target.select()}
        onChange={(e) => setV(onlyDigits(e.target.value, 5))} onBlur={save} />
      {msg && <span className="small" role="status">{msg}</span>}</label>
  );
}

function OfferCard({ x, shopId, onDone }: { x: HomeReq; shopId: string; onDone: () => void }) {
  const [price, setPrice] = useState(x.my_offer ? String(x.my_offer.price) : '');
  // a new offer starts from the shop's usual home price
  useEffect(() => {
    if (x.my_offer) return;
    void call<number | null>('shop_home_price_get', { p_shop: shopId }).then((p) => { if (p) setPrice((cur) => cur || String(p)); }).catch(() => {});
  }, [x.my_offer, shopId]);
  const [note, setNote] = useState(x.my_offer?.note ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState(!x.my_offer);
  const send = () => call('home_offer', { p_request: x.id, p_shop: shopId, p_price: Number(price), p_note: note })
    .then(() => { setEdit(false); onDone(); }).catch((e) => setErr((e as Error).message));
  return (
    <section className="card grid gap-2 req-card">
      <div className="between"><b>{when(x.at)}</b><span className="muted small">على بعد {x.km} كم</span></div>
      <span className="small">{FOR_LABEL[x.for_whom]} · {x.people > 1 ? `${x.people} أفراد` : 'فرد واحد'} · {svcNames(x.services)}</span>
      <span className="muted small"><Icon name="pin" size={14} /> {x.area} · {x.offers_count} عرض لحد دلوقتي</span>
      {x.notes && <span className="muted small">«{x.notes}»</span>}
      {edit ? (
        <>
          <div className="row">
            <input className="input num flex-1" dir="ltr" inputMode="numeric" placeholder="سعرك بالجنيه" value={price} onChange={(e) => setPrice(onlyDigits(e.target.value, 5))} aria-label="السعر" />
            <button className="btn" disabled={!Number(price)} onClick={send}>ابعت العرض</button>
          </div>
          <input className="input" placeholder="ملحوظة للزبون (اختياري)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="ملحوظة" />
        </>
      ) : (
        <div className="between"><span>عرضك: <b className="num">{x.my_offer?.price} جنيه</b> · مستني الزبون يختار</span>
          <button className="btn sm ghost" onClick={() => setEdit(true)}>غيّر</button></div>
      )}
      {err && <p className="err small">{err}</p>}
    </section>
  );
}
