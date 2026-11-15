'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { call, hasSession, myProfile, sb, sbAvailable } from '@/lib/sb';
import { CAIRO_AREAS } from '@/lib/areas';
import Icon from '@/components/Icon';
import BarberHomeVisits, { HomeServiceSetting } from '@/components/BarberHomeVisits';
import { MAIN_KEYS, PLANS, SERVICES, SERVICE_KEYS, TIER_LABEL } from '@/lib/catalog';
import type { PlanKey } from '@/lib/types';
import { isPhone } from '@/lib/phone';

type MyShop = {
  id: string; slug: string; name: string; is_verified: boolean; is_open: boolean; owner: boolean; state: string;
  plan: PlanKey; tier: 1 | 2 | 3; mode: 'simple' | 'system'; plan_name: string; limit: number | null; used: number; auto_accept: boolean; home_service: boolean; home_radius_km: number;
};
type Req = { request_id: string; name: string; phone: string; people: number; requested_at: string; scheduled_at: string | null; price: number; duration_min: number; members: { services: string[]; price: number }[] };
type Accepted = { id: string; no: number | null; name: string; phone: string; services: string[]; price: number; status: string; scheduled_at: string | null };
type State = {
  chairs: { id: string; position: number; barber: string; status: string }[];
  queue: { id: string; no: number; start_min: number; name: string | null; services: string[] | null; checked_in: boolean | null }[];
};
const REASONS = ['المحل زحمة دلوقتي', 'الحلاق مش موجود', 'هنقفل قريب'];
const svcName = (k: string[]) => k.map((x) => SERVICES[x as keyof typeof SERVICES]?.name ?? x).join(' + ');
const dayTime = (iso: string) => new Date(iso).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
const hmOnly = (iso: string) => new Date(iso).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
const time = (iso: string) => new Date(iso).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/**
 * The barber's screen on the real database. Sign in → register the shop and pick its tier →
 *  • الفئة التالتة (محل بسيط): requests on the phone like a ride app — accept, call the customer, close it.
 *  • الفئة التانية / الأولى (بسيستم): requests (or auto-accept), chairs and queue.
 * New requests ring and show a notification while this screen is open.
 */
export default function BarberPage() {
  const [shops, setShops] = useState<MyShop[] | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const load = useCallback(async () => {
    if (!sbAvailable) { setSignedIn(false); return; }
    const yes = await hasSession();
    setSignedIn(yes);
    if (yes) setShops(await call<MyShop[]>('my_shops').catch(() => []));
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (signedIn === null || (signedIn && shops === null)) return <Frame signedIn={false}><div className="empty">بنفتح...</div></Frame>;
  if (!signedIn) {
    return (
      <Frame signedIn={false}>
        <div className="card grid gap-3 text-center" style={{ maxWidth: 480, margin: '0 auto' }}>
          <span className="who-ico" style={{ justifySelf: 'center' }}><Icon name="scissors" size={40} /></span>
          <h1 className="h3">حساب الحلاق</h1>
          <p className="muted">اعمل حساب برقم موبايلك أو ادخل بحسابك، وبعدها سجّل محلك.</p>
          <Link className="btn lg" href="/login?as=barber">اعمل حساب حلاق</Link>
          <Link className="btn ghost" href="/login?as=barber&mode=signin">عندي حساب، ادخل</Link>
        </div>
      </Frame>
    );
  }
  if (!shops!.length) return <Frame signedIn><RegisterShop onDone={load} /></Frame>;
  const shop = shops![0];
  return <Frame signedIn>{shop.mode === 'simple' ? <SimpleDesk shop={shop} reload={load} /> : <SystemDesk shop={shop} reload={load} />}</Frame>;
}

function Frame({ children, signedIn }: { children: React.ReactNode; signedIn: boolean }) {
  return (
    <div className="dash">
      <header className="dash-top">
        <div className="dash-inner dash-head">
          <div className="brand"><span className="pole" aria-hidden="true" style={{ height: 32 }} /><div><div className="logo" style={{ color: 'var(--accent)' }}>احلقلي</div><span className="muted small">حساب المحل</span></div></div>
          {signedIn && <button className="btn sm ghost" onClick={() => sb().auth.signOut().then(() => location.assign('/login'))}>خروج</button>}
        </div>
      </header>
      <main className="dash-inner dash-body">{children}</main>
    </div>
  );
}

/** Tier cards: what each tier is for, its price and monthly customers. */
function TierPick({ value, onPick }: { value: PlanKey; onPick: (k: PlanKey) => void }) {
  return (
    <div className="tier-pick">
      {[...PLANS].reverse().map((p) => (
        <button type="button" key={p.key} className={`tier-card${value === p.key ? ' on' : ''}`} onClick={() => onPick(p.key)} aria-pressed={value === p.key}>
          <span className="tier-no">{TIER_LABEL[p.tier]}</span>
          <b>{p.name}</b>
          <span className="tier-price num">{p.usd}$ <span className="muted small">في الشهر</span></span>
          <span className="small">{p.bookings ? `لحد ${p.bookings.toLocaleString('ar-EG')} عميل في الشهر` : 'عملاء من غير حد'}</span>
          <span className="muted small">{p.blurb}</span>
        </button>
      ))}
    </div>
  );
}

function RegisterShop({ onDone }: { onDone: () => void }) {
  const [me, setMe] = useState<{ full_name: string; phone: string | null } | null>(null);
  const [f, setF] = useState({ phone: '', shop: '', area: '', hours: '12 ظ – 12 بالليل', chairs: '' });
  const [tier, setTier] = useState<PlanKey>('start');
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(SERVICE_KEYS.map((k) => [k, MAIN_KEYS.includes(k) ? String(SERVICES[k].basePrice) : ''])));
  const [loc, setLoc] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void myProfile().then((p) => { setMe(p); if (p?.phone) setF((x) => ({ ...x, phone: p.phone! })); }); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const here = () => navigator.geolocation?.getCurrentPosition(
    (p) => setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, label: 'مكان المحل من الموبايل' }),
    () => setErr('مقدرناش نحدد المكان. اختار المنطقة.'),
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!isPhone(f.phone)) return setErr('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.');
    if (f.shop.trim().length < 2) return setErr('اكتب اسم المحل.');
    if (!loc) return setErr('حدد مكان المحل.');
    const name = me?.full_name || 'صاحب المحل';
    const barbers = [name, ...f.chairs.split(/[،,\n]/)].map((x) => x.trim()).filter(Boolean);
    const priced: Record<string, number> = {};
    for (const k of SERVICE_KEYS) { const v = Number(prices[k]); if (v > 0) priced[k] = Math.round(v); }
    if (!Object.keys(priced).length) return setErr('حط سعر خدمة واحدة على الأقل.');
    setBusy(true);
    try {
      const sid = await call<string>('register_owner', {
        p_name: name, p_phone: f.phone, p_shop_name: f.shop, p_area: f.area || loc.label, p_lat: loc.lat, p_lng: loc.lng,
        p_hours: f.hours, p_barbers: barbers, p_prices: priced,
      });
      await call('shop_choose_tier', { p_shop: sid, p_plan: tier });
      onDone();
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <form className="grid gap-3" onSubmit={submit} noValidate style={{ maxWidth: 640 }}>
      <h1 className="h3">سجّل محلك على احلقلي{me?.full_name ? `، يا ${me.full_name}` : ''}</h1>
      <span className="muted small">بعد ما تسجّل، فريق احلقلي بيراجع المحل ويفعّله. أول 7 أيام ببلاش من يوم التفعيل.</span>
      <h2 className="step-title"><span className="step-no num">1</span>نوع محلك</h2>
      <TierPick value={tier} onPick={setTier} />
      <h2 className="step-title"><span className="step-no num">2</span>بيانات المحل</h2>
      <div className="card grid gap-2.5">
        <input className="input" placeholder="اسم المحل" value={f.shop} onChange={set('shop')} aria-label="اسم المحل" />
        {!me?.phone && <input className="input num" dir="ltr" inputMode="numeric" placeholder="رقم موبايلك 01xxxxxxxxx" value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: e.target.value.replace(/\D/g, '').slice(0, 11) }))} aria-label="رقم موبايلك" />}
        <input className="input" placeholder="العنوان (الشارع والمنطقة)" value={f.area} onChange={set('area')} aria-label="العنوان" />
        <b className="small">مكان المحل</b>
        <button type="button" className="btn ghost" onClick={here}><Icon name="pin" size={18} />أنا في المحل دلوقتي</button>
        <div className="area-picker">{CAIRO_AREAS.map((a) => <button type="button" key={a.name} className={`chip${loc?.label === a.name ? ' on' : ''}`} onClick={() => setLoc({ lat: a.lat, lng: a.lng, label: a.name })}>{a.name}</button>)}</div>
        {loc && <span className="small">✓ {loc.label}</span>}
        <input className="input" placeholder="المواعيد" value={f.hours} onChange={set('hours')} aria-label="المواعيد" />
        {tier !== 'start' && <input className="input" placeholder="أسماء الحلاقين التانيين (افصل بفاصلة)" value={f.chairs} onChange={set('chairs')} aria-label="الحلاقين" />}
      </div>
      <h2 className="step-title"><span className="step-no num">3</span>أسعارك (بالجنيه)</h2>
      <div className="card grid gap-2">
        {SERVICE_KEYS.map((k) => (
          <label key={k} className="price-row"><span>{SERVICES[k].name}</span><input className="input num" dir="ltr" inputMode="numeric" placeholder="—" value={prices[k]} onChange={(e) => setPrices((x) => ({ ...x, [k]: e.target.value.replace(/\D/g, '').slice(0, 4) }))} /></label>
        ))}
        <span className="muted small">سيب الخانة فاضية لو مش بتعمل الخدمة دي.</span>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn lg" disabled={busy}>{busy ? 'بنسجّل...' : 'سجّل المحل'}</button>
    </form>
  );
}

/** Rings, vibrates and shows a system notification when new requests arrive (while the screen is open). */
function useNewRequestAlert(ids: string[]) {
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const fresh = seen.current ? ids.filter((x) => !seen.current!.has(x)) : [];
    seen.current = new Set(ids);
    document.title = ids.length ? `(${ids.length}) طلبات · احلقلي` : 'احلقلي';
    if (!fresh.length) return;
    try {
      const ctx = new AudioContext();
      [0, 0.25, 0.5].forEach((t) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(ctx.destination);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15);
      });
    } catch { /* sound blocked until the page is tapped once */ }
    navigator.vibrate?.([200, 100, 200]);
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification('طلب حجز جديد', { body: 'افتح احلقلي واقبل أو ارفض.', icon: '/icon.svg', tag: 'ehlaqly-request' }); } catch { /* ignore */ }
    }
  }, [ids]);
}

function NotifyButton() {
  const [perm, setPerm] = useState<string>('default');
  useEffect(() => { if ('Notification' in window) setPerm(Notification.permission); else setPerm('none'); }, []);
  if (perm === 'granted' || perm === 'none') return null;
  return (
    <button className="btn ghost" onClick={() => Notification.requestPermission().then(setPerm)}>
      <Icon name="bell" size={18} />{perm === 'denied' ? 'الإشعارات مقفولة من المتصفح' : 'شغّل إشعارات الطلبات'}
    </button>
  );
}

function ShopHead({ shop, children }: { shop: MyShop; children?: React.ReactNode }) {
  return (
    <div className="card grid gap-2">
      <div className="between"><h1 className="h3">{shop.name}</h1>
        <span className={`pill ${shop.is_verified ? 'ok' : 'warn'}`}>{shop.is_verified ? 'مفعّل' : 'تحت المراجعة'}</span></div>
      <span className="small"><b>{TIER_LABEL[shop.tier]} · {shop.plan_name}</b> · {shop.limit ? `${shop.used.toLocaleString('ar-EG')} من ${shop.limit.toLocaleString('ar-EG')} عميل الشهر ده` : `${shop.used.toLocaleString('ar-EG')} عميل الشهر ده (من غير حد)`}</span>
      {!shop.is_verified && <span className="muted small">فريق احلقلي بيراجع المحل. أول ما يتفعّل هيظهر للزباين ويبدأ ييجيلك طلبات.</span>}
      {shop.state === 'trial' && <span className="muted small">إنت في فترة التجربة ببلاش.</span>}
      {shop.state === 'ended' && <span className="note warn"><span>الاشتراك خلص، فالمحل مش ظاهر للزباين.</span></span>}
      {children}
    </div>
  );
}

function useDesk(shop: MyShop, withState: boolean) {
  const [reqs, setReqs] = useState<Req[]>([]);
  const [accepted, setAccepted] = useState<Accepted[]>([]);
  const [st, setSt] = useState<State | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [r, a, s] = await Promise.all([
        call<Req[]>('shop_requests', { p_shop: shop.id }),
        call<Accepted[]>('shop_accepted', { p_shop: shop.id }),
        withState ? call<State>('shop_state', { p_shop: shop.id }) : Promise.resolve(null),
      ]);
      setReqs(r); setAccepted(a); setSt(s);
    } catch (e) { setMsg((e as Error).message); }
  }, [shop.id, withState]);
  useEffect(() => { void load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  useNewRequestAlert(reqs.map((r) => r.request_id));
  const act = async (fn: string, args: Record<string, unknown>, ok?: string) => {
    try {
      const r = await call<{ numbers?: number[] } | null>(fn, args);
      setMsg(ok ? ok + (r?.numbers ? ` · الأرقام: ${r.numbers.map((n) => `#${n}`).join(' و')}` : '') : null);
      await load(); return true;
    } catch (e) { setMsg((e as Error).message); return false; }
  };
  return { reqs, accepted, st, msg, act };
}

function RequestCard({ r, act, big }: { r: Req; act: ReturnType<typeof useDesk>['act']; big?: boolean }) {
  const [rejecting, setRejecting] = useState(false);
  return (
    <div className={`card grid gap-2 req-card${big ? ' big' : ''}`}>
      <div className="between"><b style={{ fontSize: big ? 20 : 17 }}>{r.name}{r.people > 1 ? ` · ${r.people} أفراد` : ''}</b><span className="num" style={{ fontSize: big ? 20 : 16 }}>{r.price} جنيه</span></div>
      {r.scheduled_at ? <span className="appt"><Icon name="clock" size={16} />ميعاد: {dayTime(r.scheduled_at)}</span> : <span className="appt now"><Icon name="walk" size={16} />جاي دلوقتي</span>}
      {r.members.map((m, i) => <span key={i} className="small">{r.people > 1 ? `الفرد ${i + 1}: ` : ''}{svcName(m.services)}</span>)}
      <span className="muted small">الطلب من {time(r.requested_at)} · لو ما ردتش خلال {r.scheduled_at ? 'ساعة' : '10 دقايق'} بيتلغي</span>
      {rejecting ? (
        <div className="grid gap-2">
          <div className="chips">{REASONS.map((x) => <button key={x} className="chip" onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: false, p_reason: x }, 'اترفض الطلب.')}>{x}</button>)}</div>
          <button className="btn sm ghost" onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: false, p_reason: '' }, 'اترفض الطلب.')}>ارفض من غير سبب</button>
        </div>
      ) : (
        <div className="actions two">
          <button className={`btn${big ? ' xl' : ''}`} onClick={() => act('shop_respond', { p_request: r.request_id, p_accept: true }, 'اتقبل الطلب')}><Icon name="check" size={20} />اقبل</button>
          <button className={`btn danger${big ? ' xl' : ''}`} onClick={() => setRejecting(true)}>ارفض</button>
        </div>
      )}
    </div>
  );
}

function OpenToggle({ shop, act }: { shop: MyShop; act: ReturnType<typeof useDesk>['act'] }) {
  const [open, setOpen] = useState(shop.is_open);
  if (!shop.owner || !shop.is_verified) return null;
  return (
    <button className={`btn ${open ? 'ghost' : ''}`} onClick={async () => { if (await act('shop_update', { p_shop: shop.id, p_is_open: !open })) setOpen(!open); }}>
      {open ? 'اقفل المحل (وقف الطلبات)' : 'افتح المحل للطلبات'}
    </button>
  );
}

/** الفئة التالتة: like a ride app. Incoming request → accept → call the customer → done / didn't come. */
function SimpleDesk({ shop, reload }: { shop: MyShop; reload: () => void }) {
  const { reqs, accepted, msg, act } = useDesk(shop, false);
  return (
    <>
      <ShopHead shop={shop}><OpenToggle shop={shop} act={act} /><NotifyButton /></ShopHead>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      <h2 className="step-title"><Icon name="bell" size={22} />طلبات جديدة ({reqs.length})</h2>
      {reqs.length ? reqs.map((r) => <RequestCard key={r.request_id} r={r} act={act} big />)
        : <div className="empty">مستني طلبات... أول ما زبون يطلب هيرن هنا.</div>}
      <h2 className="step-title"><Icon name="users" size={22} />اتقبلوا ({accepted.length})</h2>
      {accepted.map((a) => (
        <div key={a.id} className="card grid gap-2">
          <div className="between"><b>{a.no != null ? `#${a.no} · ` : ''}{a.name}</b><span className="num">{a.price} جنيه</span></div>
          {a.scheduled_at && <span className="appt"><Icon name="clock" size={16} />ميعاد: {dayTime(a.scheduled_at)}</span>}
          <span className="small">{svcName(a.services)}</span>
          <a className="btn" href={`tel:${a.phone}`}><Icon name="phone" size={20} />كلّم الزبون <span className="num" dir="ltr">{a.phone}</span></a>
          {a.status === 'booked' ? (
            <button className="btn ghost danger" onClick={() => act('shop_close_ticket', { p_ticket: a.id, p_outcome: 'cancel' }, 'الميعاد اتلغى واتبلغ الزبون.')}>الغي الميعاد</button>
          ) : (
          <div className="actions two">
            <button className="btn ghost" onClick={() => act('shop_close_ticket', { p_ticket: a.id, p_outcome: 'done' }, 'خلص. اتسجل إنه دفع في المحل.')}>خلص ودفع</button>
            <button className="btn ghost danger" onClick={() => act('shop_close_ticket', { p_ticket: a.id, p_outcome: 'no_show' }, 'اتسجل غياب.')}>مجاش</button>
          </div>
          )}
        </div>
      ))}
      <h2 className="step-title"><Icon name="home" size={22} />طلبات البيت</h2>
      <HomeServiceSetting shopId={shop.id} on={shop.home_service} radius={shop.home_radius_km} owner={shop.owner} onChange={reload} />
      <BarberHomeVisits shopId={shop.id} enabled={shop.home_service} />
      {shop.state === 'trial' && shop.owner && <TierChange shop={shop} reload={reload} />}
      <Link href="/" className="muted small underline">الصفحة الرئيسية</Link>
    </>
  );
}

/** الفئة التانية والأولى: requests (or auto-accept), chairs and queue. */
function SystemDesk({ shop, reload }: { shop: MyShop; reload: () => void }) {
  const { reqs, accepted, st, msg, act } = useDesk(shop, true);
  const [tab, setTab] = useState<'requests' | 'queue' | 'home' | 'settings'>('requests');
  const [auto, setAuto] = useState(shop.auto_accept);
  return (
    <>
      <ShopHead shop={shop}><OpenToggle shop={shop} act={act} /><NotifyButton /></ShopHead>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      <nav className="tabs">
        <button className={`tab${tab === 'requests' ? ' on' : ''}`} onClick={() => setTab('requests')}>الطلبات{reqs.length ? ` (${reqs.length})` : ''}</button>
        <button className={`tab${tab === 'queue' ? ' on' : ''}`} onClick={() => setTab('queue')}>الدور ({st?.queue.length ?? 0})</button>
        <button className={`tab${tab === 'home' ? ' on' : ''}`} onClick={() => setTab('home')}>طلبات البيت</button>
        <button className={`tab${tab === 'settings' ? ' on' : ''}`} onClick={() => setTab('settings')}>الإعدادات</button>
      </nav>

      {tab === 'requests' && (
        <>
          <p className={`note ${auto ? 'ok' : ''}`}><Icon name={auto ? 'check' : 'bell'} size={18} />
            <span>{auto ? 'القبول التلقائي شغال: كل حجز بيدخل الدور على طول ويوصلك إشعار.' : 'كل حجز لازم تأكده الأول. تقدر تشغّل القبول التلقائي من «الإعدادات».'}</span></p>
          {reqs.length ? reqs.map((r) => <RequestCard key={r.request_id} r={r} act={act} />)
            : <div className="empty">مفيش طلبات مستنية دلوقتي.</div>}
          {accepted.some((a) => a.status === 'booked') && <h2 className="step-title"><Icon name="clock" size={20} />مواعيد جاية</h2>}
          {accepted.filter((a) => a.status === 'booked').map((a) => (
            <div key={a.id} className="qitem"><span className="qno small">{a.scheduled_at ? hmOnly(a.scheduled_at) : ''}</span>
              <div className="qmain"><b>{a.name}</b>{a.scheduled_at ? dayTime(a.scheduled_at) : ''} · {svcName(a.services)}</div>
              <a className="btn sm ghost" href={`tel:${a.phone}`} aria-label="اتصل"><Icon name="phone" size={16} /></a>
              <button className="btn sm ghost danger" onClick={() => act('shop_close_ticket', { p_ticket: a.id, p_outcome: 'cancel' }, 'الميعاد اتلغى واتبلغ الزبون.')}>الغي</button>
            </div>
          ))}
          {accepted.some((a) => a.status !== 'booked') && <h2 className="step-title">آخر اللي اتقبلوا</h2>}
          {accepted.filter((a) => a.status !== 'booked').slice(0, 6).map((a) => (
            <div key={a.id} className="qitem"><span className="qno num">#{a.no}</span>
              <div className="qmain"><b>{a.name}</b>{svcName(a.services)}</div>
              <a className="btn sm ghost" href={`tel:${a.phone}`} aria-label="اتصل"><Icon name="phone" size={16} /></a>
            </div>
          ))}
        </>
      )}

      {tab === 'queue' && st && (
        <>
          <div className="bchairs">
            {st.chairs.map((c) => (
              <div key={c.id} className={`bchair ${c.status}`}>
                <div className="row"><b className="flex-1">{c.barber}</b>
                  <span className={`pill ${c.status === 'busy' ? 'busy' : c.status === 'free' ? 'ok' : c.status === 'waiting' ? 'warn' : 'off'}`}>
                    {c.status === 'busy' ? 'بيحلق' : c.status === 'free' ? 'فاضي' : c.status === 'waiting' ? 'مستني زبون' : 'استراحة'}</span></div>
                <div className="bc-actions">
                  {c.status === 'busy' && <button className="btn sm" onClick={() => act('shop_finish', { p_chair: c.id })}>خلص</button>}
                  {c.status === 'free' && <button className="btn sm" onClick={() => act('shop_start_next', { p_chair: c.id })}>ابدأ اللي عليه الدور</button>}
                  {c.status === 'waiting' && <>
                    <button className="btn sm" onClick={() => act('shop_arrived', { p_chair: c.id })}>وصل، ابدأ</button>
                    <button className="btn sm danger" onClick={() => act('shop_no_show', { p_chair: c.id })}>مجاش</button>
                  </>}
                  {(c.status === 'free' || c.status === 'off') && <button className="btn sm ghost" onClick={() => act('shop_toggle_break', { p_chair: c.id })}>{c.status === 'off' ? 'رجع للشغل' : 'استراحة'}</button>}
                </div>
              </div>
            ))}
          </div>
          {st.queue.length ? st.queue.map((q) => (
            <div key={q.id} className="qitem"><span className="qno num">#{q.no}</span>
              <div className="qmain"><b>{q.name}</b>{q.services ? svcName(q.services) : ''} · يبدأ بعد حوالي {Math.ceil(q.start_min)} دقيقة</div>
              {q.checked_in === false && <span className="pill warn">لسه موصلش</span>}
            </div>
          )) : <div className="empty">الدور فاضي.</div>}
        </>
      )}

      {tab === 'home' && <BarberHomeVisits shopId={shop.id} enabled={shop.home_service} />}

      {tab === 'settings' && (
        <div className="card grid gap-3">
          <b>إزاي الحجوزات تدخل؟</b>
          <label className="opt-row"><input type="radio" name="accept" checked={!auto} onChange={async () => { if (await act('shop_set_auto_accept', { p_shop: shop.id, p_on: false }, 'كل حجز هيستنى تأكيدك.')) setAuto(false); }} disabled={!shop.owner} />
            <span><b>أأكد الأول</b><span className="muted small">كل طلب بيرن عندك وإنت تقبل أو ترفض.</span></span></label>
          <label className="opt-row"><input type="radio" name="accept" checked={auto} onChange={async () => { if (await act('shop_set_auto_accept', { p_shop: shop.id, p_on: true }, 'القبول التلقائي اشتغل.')) setAuto(true); }} disabled={!shop.owner} />
            <span><b>اقبل تلقائي</b><span className="muted small">الحجز يدخل الدور على طول ويوصلك إشعار. لو الباقة اتملت بيستنى تأكيدك.</span></span></label>
          {!shop.owner && <span className="muted small">صاحب المحل بس اللي يغيّر الإعدادات.</span>}
          <b>حلاقة في البيت</b>
          <HomeServiceSetting shopId={shop.id} on={shop.home_service} radius={shop.home_radius_km} owner={shop.owner} onChange={reload} />
          {shop.state === 'trial' && shop.owner && <TierChange shop={shop} reload={reload} />}
        </div>
      )}
      <Link href="/" className="muted small underline">الصفحة الرئيسية</Link>
    </>
  );
}

/** During the free trial the owner can switch tier freely. */
function TierChange({ shop, reload }: { shop: MyShop; reload: () => void }) {
  const [pick, setPick] = useState<PlanKey>(shop.plan);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <b>غيّر نوع محلك (ببلاش في فترة التجربة)</b>
      <TierPick value={pick} onPick={setPick} />
      {err && <p className="err">{err}</p>}
      {pick !== shop.plan && <button className="btn" onClick={() => call('shop_choose_tier', { p_shop: shop.id, p_plan: pick }).then(reload).catch((e) => setErr((e as Error).message))}>غيّر لـ {PLANS.find((p) => p.key === pick)?.name}</button>}
    </div>
  );
}
