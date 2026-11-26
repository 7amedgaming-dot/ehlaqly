'use client';
import { onlyDigits } from '@/lib/format';
import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '@/lib/sb';
import { SERVICES, svcLabel } from '@/lib/catalog';
import { useT } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';
import { useLive } from '@/lib/live';
import HomeChat from '@/components/HomeChat';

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
  const translate = useT();
  const t = useT();
  const [saved, setSaved] = useState(0);
  const [r, setR] = useState(String(radius));
  const [err, setErr] = useState<string | null>(null);
  const save = (next: boolean, km = radius) => {
    setErr(null);
    return call('shop_set_home', { p_shop: shopId, p_on: next, p_radius: km }).then(() => { setSaved(Date.now()); onChange(); }).catch((e) => { setR(String(radius)); setErr((e as Error).message); });
  };
  const commitRadius = () => {
    const km = r === '' ? radius : Math.min(50, Math.max(1, Number(r)));
    setR(String(km));
    if (km !== radius) void save(true, km);
  };
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(0), 3500);
    return () => clearTimeout(timer);
  }, [saved]);
  return (
    <div className="grid gap-2">
      <label className="opt-row"><input type="checkbox" checked={on} disabled={!owner} onChange={(e) => save(e.target.checked)} />
        <span><b>{translate('بروح البيوت')}</b><span className="muted small">{translate('هتوصلك طلبات «حلاق للبيت» القريبة وتبعت عرض سعرك.')}</span></span></label>
      {on && (
        <label className="price-row"><span>{translate('لحد كام كيلو؟')}</span>
          <input className="input num" dir="ltr" inputMode="numeric" value={r} disabled={!owner}
            onChange={(e) => setR(onlyDigits(e.target.value).slice(0, 2))} onBlur={commitRadius} /></label>
      )}
      {!!saved && <p className="note ok" role="status"><Icon name="check" size={16} />{t('اتحفظ.')}</p>}
      {on && owner && <HomePriceSetting key={shopId} shopId={shopId} />}
      {err && <p className="err small">{err}</p>}
    </div>
  );
}

function HomePriceSetting({ shopId }: { shopId: string }) {
  const t = useT();
  const [saved, setSaved] = useState<string | null>(null);
  const [price, setPrice] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void call<number | null>('shop_home_price', { p_shop: shopId }).then((value) => {
      if (active) { const text = value == null ? '' : String(value); setSaved(text); setPrice(text); }
    }).catch((e) => { if (active) setMsg({ ok: false, text: (e as Error).message }); });
    return () => { active = false; };
  }, [shopId]);
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await call('shop_home_price_set', { p_shop: shopId, p_price: price === '' ? null : Number(price) });
      setSaved(price);
      setMsg({ ok: true, text: t('اتحفظ سعر الزيارة.') });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return <div className="grid gap-2">
    <label className="price-row"><span>{t('سعر الزيارة المعتاد (جنيه)')}</span>
      <input className="input num" inputMode="numeric" dir="ltr" disabled={busy || saved === null} value={price}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setPrice(onlyDigits(e.target.value).slice(0, 6))} />
    </label>
    <span className="muted small">{t('السعر ده بيظهر في العرض الجديد وتقدر تغيّره قبل ما تبعته. سيبه فاضي لو عايز تكتب سعر كل مرة.')}</span>
    {price !== saved && <button type="button" className="btn sm ghost" disabled={busy || saved === null} onClick={save}>{t('احفظ سعر الزيارة')}</button>}
    {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.text}</p>}
  </div>;
}

/** Home-visit requests near the shop: send a price offer; when chosen, the address, phone and chat appear. */
export default function BarberHomeVisits({ shopId, enabled }: { shopId: string; enabled: boolean }) {
  const translate = useT();
  const [defaultPrice, setDefaultPrice] = useState<number | null>(null);
  const [list, setList] = useState<HomeReq[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const load = useCallback(async () => {
    try {
      const [requests, price] = await Promise.all([
        call<HomeReq[]>('home_shop_requests', { p_shop: shopId }),
        call<number | null>('shop_home_price', { p_shop: shopId }),
      ]);
      setList(requests);
      setDefaultPrice(price);
    }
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

  if (!enabled) return <div className="empty">{translate('فعّل «بروح البيوت» من الإعدادات عشان توصلك طلبات الحلاقة في البيت.')}</div>;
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
            {x.phone && <a className="btn" href={`tel:${x.phone}`}><Icon name="phone" size={18} />{translate('كلّم الزبون')}</a>}
            {x.lat != null && <a className="btn ghost" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}`}><Icon name="map" size={18} />{translate('الخريطة')}</a>}
          </div>
          <HomeChat requestId={x.id} other={x.customer ?? 'الزبون'} />
          {x.status === 'booked' && <button className="btn sm ghost" onClick={() => call('home_done', { p_request: x.id }).then(load).catch((e) => setMsg((e as Error).message))}>{translate('خلصت الحلاقة')}</button>}
        </section>
      ))}
      {open.length ? open.map((x) => <OfferCard key={x.id} x={x} shopId={shopId} defaultPrice={defaultPrice} onDone={load} />)
        : !booked.length && <div className="empty">{translate('مفيش طلبات حلاقة في البيت قريبة دلوقتي.')}</div>}
    </>
  );
}

function OfferCard({ x, shopId, defaultPrice, onDone }: { x: HomeReq; shopId: string; defaultPrice: number | null; onDone: () => void }) {
  const translate = useT();
  const [price, setPrice] = useState<string | null>(null);
  const [note, setNote] = useState(x.my_offer?.note ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState(!x.my_offer);
  const offerPrice = price ?? String(x.my_offer?.price ?? defaultPrice ?? '');
  const send = () => call('home_offer', { p_request: x.id, p_shop: shopId, p_price: Number(offerPrice), p_note: note })
    .then(() => { setEdit(false); onDone(); }).catch((e) => setErr((e as Error).message));
  return (
    <section className="card grid gap-2 req-card">
      <div className="between"><b>{when(x.at)}</b><span className="muted small">{translate('على بعد')}{' '}{x.km}{' '}{translate('كم')}</span></div>
      <span className="small">{FOR_LABEL[x.for_whom]} · {x.people > 1 ? `${x.people} أفراد` : 'فرد واحد'} · {svcNames(x.services)}</span>
      <span className="muted small"><Icon name="pin" size={14} /> {x.area} · {x.offers_count}{' '}{translate('عرض لحد دلوقتي')}</span>
      {x.notes && <span className="muted small">«{x.notes}»</span>}
      {edit ? (
        <>
          <div className="row">
            <input className="input num flex-1" dir="ltr" inputMode="numeric" placeholder={translate('سعرك بالجنيه')} value={offerPrice} onChange={(e) => setPrice(onlyDigits(e.target.value).slice(0, 6))} aria-label={translate('السعر')} />
            <button className="btn" disabled={!Number(offerPrice)} onClick={send}>{translate('ابعت العرض')}</button>
          </div>
          <input className="input" placeholder={translate('ملحوظة للزبون (اختياري)')} value={note} onChange={(e) => setNote(e.target.value)} aria-label={translate('ملحوظة')} />
        </>
      ) : (
        <div className="between"><span>{translate('عرضك:')}{' '}<b className="num">{x.my_offer?.price}{' '}{translate('جنيه')}</b>{' '}{translate('· مستني الزبون يختار')}</span>
          <button className="btn sm ghost" onClick={() => setEdit(true)}>{translate('غيّر')}</button></div>
      )}
      {err && <p className="err small">{err}</p>}
    </section>
  );
}
