'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, hasSession, myProfile } from '@/lib/sb';
import { MAX_PEOPLE, SERVICE_ICON } from '@/lib/catalog';
import { PHONE_RE } from '@/lib/format';
import Icon from '@/components/Icon';

type Svc = { key: string; name: string; duration_min: number; price: number };
type PublicShop = {
  id: string; slug: string; name: string; area: string; lat: number; lng: number; hours: string; offer: string | null;
  photos: string[]; rating_avg: number; rating_count: number; is_open: boolean; bookable: boolean;
  services: Svc[]; chairs: { id: string; barber: string; status: string }[]; queue_len: number; free_chairs: number;
  google_place_id: string | null; mode?: 'simple' | 'system';
};
const KEEP = (slug: string) => `ehlaqly:pick:${slug}`;

/**
 * A real shop's page and booking request, on the live database. Same steps as the app's booking:
 * people → each person's services (this shop's prices) → name and phone → send the request.
 * The barber accepts or rejects it; until then there is no ticket number or wait time.
 */
export default function LiveShop({ slug }: { slug: string }) {
  const router = useRouter();
  const [shop, setShop] = useState<PublicShop | null | undefined>(undefined);
  const [people, setPeople] = useState(1);
  const [members, setMembers] = useState<string[][]>([[]]);
  const [active, setActive] = useState(0);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [needPhone, setNeedPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    call<PublicShop | null>('shop_public', { p_slug: slug }).then(setShop).catch(() => setShop(null));
    // Choices made before signing in are kept for this shop.
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEEP(slug)) || 'null') as { people: number; members: string[][] } | null;
      if (kept) { setPeople(kept.people); setMembers(kept.members); }
    } catch { /* nothing kept */ }
    hasSession().then(async (yes) => {
      setSignedIn(yes);
      if (!yes) return;
      const p = await myProfile();
      if (p) { setName(p.full_name ?? ''); setPhone(p.phone ?? ''); setNeedPhone(!p.phone); }
    }).catch(() => {});
  }, [slug]);

  useEffect(() => {
    try { sessionStorage.setItem(KEEP(slug), JSON.stringify({ people, members })); } catch { /* ignore */ }
  }, [slug, people, members]);

  const bySvc = useMemo(() => new Map((shop?.services ?? []).map((s) => [s.key, s])), [shop]);
  const orders = members.slice(0, people);
  const totals = orders.map((m) => m.reduce((a, k) => ({ price: a.price + (bySvc.get(k)?.price ?? 0), min: a.min + (bySvc.get(k)?.duration_min ?? 0) }), { price: 0, min: 0 }));
  const total = totals.reduce((a, t) => a + t.price, 0);
  const missing = orders.some((m) => !m.length);

  if (shop === undefined) return <div className="c-pad"><div className="empty">بنفتح المحل...</div></div>;
  if (shop === null) {
    return <div className="c-pad"><div className="empty">المحل ده مش متاح على احلقلي دلوقتي.<Link className="btn sm" href="/explore">شوف الحلاقين القريبين</Link></div></div>;
  }

  const resize = (n: number) => {
    const next = Math.max(1, Math.min(MAX_PEOPLE, n));
    setPeople(next);
    setMembers((cur) => Array.from({ length: next }, (_, i) => cur[i] ?? []));
    setActive((a) => Math.min(a, next - 1));
  };
  const toggle = (k: string) => setMembers((cur) => cur.map((m, i) => {
    if (i !== active) return m;
    if (m.includes(k)) return m.filter((x) => x !== k);
    if (k === 'both') return [...m.filter((x) => x !== 'hair' && x !== 'beard'), k];
    if (k === 'hair' || k === 'beard') return [...m.filter((x) => x !== 'both'), k];
    return [...m, k];
  }));

  const send = async () => {
    setErr(null);
    if (missing) return setErr('اختار خدمة لكل فرد.');
    if (!signedIn) { router.push(`/login?as=customer&next=${encodeURIComponent(`/s/${slug}#book`)}`); return; }
    if (needPhone) {
      if (name.trim().length < 2) return setErr('اكتب اسمك.');
      if (!PHONE_RE.test(phone)) return setErr('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.');
    }
    setBusy(true);
    try {
      if (needPhone) { await call('ensure_profile', { p_name: name.trim(), p_phone: phone }); setNeedPhone(false); }
      const requestId = `r-${shop.id.slice(0, 8)}-${Date.now().toString(36)}`;
      const r = await call<{ request_id: string }>('book', {
        p_shop: shop.id, p_members: orders, p_pref_chair: null, p_mode: 'walk', p_travel_min: 10, p_request_id: requestId,
      });
      try { sessionStorage.removeItem(KEEP(slug)); localStorage.setItem('ehlaqly:request', r.request_id); } catch { /* ignore */ }
      router.push(`/r/${r.request_id}`);
    } catch (e) {
      const msg = (e as Error).message;
      setErr(msg);
      if (msg.includes('حجز شغال')) {
        try { const last = localStorage.getItem('ehlaqly:request'); if (last) router.push(`/r/${last}`); } catch { /* ignore */ }
      }
    } finally {
      setBusy(false);
    }
  };

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${shop.lat},${shop.lng}${shop.google_place_id ? `&query_place_id=${shop.google_place_id}` : ''}`;
  const freeNow = shop.chairs.filter((c) => c.status === 'free').length;

  return (
    <div className="c-pad">
      <Link href="/explore" className="back"><Icon name="arrowBack" size={20} />رجوع</Link>
      <div className="grid gap-1.5">
        <h1 className="title big">{shop.name}</h1>
        <span className="row small">
          <span className="rate"><Icon name="star" size={16} />{shop.rating_count ? Number(shop.rating_avg).toFixed(1) : 'جديد'}</span>
          <span className="muted">({shop.rating_count} تقييم على احلقلي) · {shop.area}</span>
        </span>
        {shop.hours && <span className="muted small ico-inline"><Icon name="clock" size={16} />{shop.hours}</span>}
        {shop.offer && <span className="offer"><Icon name="gift" size={17} />{shop.offer}</span>}
        <a className="small underline" href={mapsUrl} target="_blank" rel="noreferrer">شاهد المكان على Google Maps</a>
      </div>

      <div className="status-card">
        <div className={`status-big ${shop.is_open ? (freeNow ? 'ok' : 'warn') : 'off'}`}><i aria-hidden="true" />
          {!shop.is_open ? 'مقفول دلوقتي' : freeNow ? `${freeNow} كرسي فاضي دلوقتي` : `${shop.queue_len} في الدور`}
        </div>
        <div className="seats lg">{shop.chairs.map((c) => <span key={c.id} className={`seat ${c.status}`} title={c.barber} />)}</div>
      </div>

      {!shop.bookable || !shop.is_open ? (
        <p className="note warn"><span>{!shop.is_open ? 'المحل مقفول دلوقتي. جرّب وقت تاني.' : 'المحل ده مش بياخد حجوزات من احلقلي دلوقتي.'}</span></p>
      ) : (
        <>
          <h2 id="book" className="step-title"><span className="step-no num">1</span>كام فرد؟</h2>
          <div className="people-pick" role="group" aria-label="عدد الأفراد">
            <button className="step" onClick={() => resize(people - 1)} disabled={people <= 1} aria-label="أقل"><Icon name="minus" size={26} /></button>
            <div className="people-mid">
              <span className="people-icons" aria-hidden="true">{Array.from({ length: people }, (_, i) => <Icon key={i} name="user" size={22} />)}</span>
              <b className="num">{people === 1 ? 'فرد واحد' : people === 2 ? 'فردين' : `${people} أفراد`}</b>
            </div>
            <button className="step" onClick={() => resize(people + 1)} disabled={people >= MAX_PEOPLE} aria-label="أكتر"><Icon name="plus" size={26} /></button>
          </div>
          {people > 1 && (
            <div className="person-tabs" role="tablist">
              {orders.map((_, i) => (
                <button key={i} role="tab" aria-selected={active === i} className={`person-tab${active === i ? ' on' : ''}`} onClick={() => setActive(i)}>
                  <Icon name="user" size={18} />الفرد {i + 1}{orders[i].length ? ' ✓' : ''}
                </button>
              ))}
            </div>
          )}

          <h2 className="step-title"><span className="step-no num">2</span>{people > 1 ? `خدمات الفرد ${active + 1}` : 'الخدمات'}</h2>
          <div className="svc-grid three">
            {shop.services.map((sv) => {
              const on = orders[active]?.includes(sv.key);
              return (
                <button key={sv.key} className={`svc${on ? ' on' : ''}`} onClick={() => toggle(sv.key)} aria-pressed={on}>
                  {on && <span className="svc-check" aria-hidden="true"><Icon name="check" size={14} /></span>}
                  <span className="svc-ico" aria-hidden="true"><Icon name={SERVICE_ICON[sv.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={24} /></span>
                  <b>{sv.name}</b>
                  <span className="num">{sv.price} جنيه</span>
                </button>
              );
            })}
          </div>

          <h2 className="step-title"><span className="step-no num">3</span>ابعت طلب الحجز</h2>
          <div className="summary">
            {orders.map((m, i) => (
              <div key={i} className="picked-line">
                {people > 1 && <b>الفرد {i + 1}</b>}
                {m.length ? m.map((k) => <span key={k}>{bySvc.get(k)?.name}</span>) : <span className="muted">لسه ما اخترتش</span>}
                <b className="num">{totals[i].price} جنيه</b>
              </div>
            ))}
            <div className="sum-row"><span>الحساب كله</span><b className="num">{total} جنيه</b></div>
            {signedIn && needPhone && (
              <div className="grid gap-2">
                <span className="small">المحل محتاج رقمك عشان يكلمك.</span>
                <div className="field"><label htmlFor="bk-name">اسمك</label><input id="bk-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" /></div>
                <div className="field"><label htmlFor="bk-phone">رقم موبايلك</label><input id="bk-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} autoComplete="tel" /></div>
              </div>
            )}
            <p className="note"><Icon name="bell" size={18} /><span>{shop.mode === 'simple'
              ? 'الطلب بيروح للحلاق على موبايله. لما يقبل هيظهرلك رقمك، والمحل هيكلمك على رقمك.'
              : 'الطلب بيروح للحلاق يأكده. رقم الدور ووقتك بيظهروا بعد ما يقبل.'}</span></p>
            {!signedIn && <p className="note warn"><Icon name="user" size={18} /><span>عشان تحجز لازم تعمل حساب الأول (ثواني). اختياراتك هتفضل محفوظة.</span></p>}
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn xl" onClick={send} disabled={busy || missing}>{busy ? 'بنبعت الطلب...' : missing ? 'اختار خدمة لكل فرد' : !signedIn ? 'اعمل حساب وكمّل الحجز' : people > 1 ? `ابعت طلب لـ ${people} أفراد` : 'ابعت طلب الحجز'}</button>
            <p className="muted small text-center">الحجز ببلاش. بتدفع للحلاق بعد ما تخلص.</p>
          </div>
        </>
      )}
    </div>
  );
}
