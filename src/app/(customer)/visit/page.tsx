'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { call, hasSession, myProfile, sbAvailable } from '@/lib/sb';
import { CAIRO_AREAS } from '@/lib/areas';
import { SERVICES, SERVICE_ICON, SERVICE_KEYS, svcLabel } from '@/lib/catalog';
import { PHONE_RE, onlyDigits } from '@/lib/format';
import Icon from '@/components/Icon';
import { useLive } from '@/lib/live';
import HomeChat from '@/components/HomeChat';
import { askConfirm } from '@/components/Dialogs';

type Offer = { id: string; shop: string; slug: string; price: number; note: string; status: string; rating_avg: number; rating_count: number; km: number; phone: string | null };
type HomeReq = { id: string; area: string; address: string; for_whom: string; people: number; services: string[]; at: string; notes: string; status: string; offers: Offer[] };
const FOR = [{ k: 'adult', label: 'كبير', icon: 'user' }, { k: 'child', label: 'طفل', icon: 'child' }, { k: 'both', label: 'الاتنين', icon: 'users' }] as const;
const FOR_LABEL: Record<string, string> = { adult: 'كبير', child: 'طفل', both: 'كبار وأطفال' };
const when = (iso: string) => new Date(iso).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
const svcNames = (k: string[]) => k.map((x) => svcLabel(x)).join(' + ');
const KEEP = 'ehlaqly:visit-draft';

/** «حلاق للبيت»: write the request → barbers send price offers → pick one → chat. */
export default function VisitPage() {
  const [signed, setSigned] = useState<boolean | null>(null);
  const [reqs, setReqs] = useState<HomeReq[] | null>(null);
  const [writing, setWriting] = useState(false);
  const load = useCallback(async () => {
    if (!sbAvailable) { setSigned(false); return; }
    const yes = await hasSession(); setSigned(yes);
    if (yes) setReqs(await call<HomeReq[]>('home_my_requests').catch(() => []));
  }, []);
  useLive(load, [{ table: 'mine' }], 20000);

  const active = (reqs ?? []).filter((r) => r.status === 'open' || r.status === 'booked');
  const showForm = writing || (signed !== null && (!signed || (reqs !== null && !active.length)));

  return (
    <div className="c-pad">
      <Link href="/explore" className="back"><Icon name="arrowBack" size={20} />رجوع</Link>
      <div className="who-head"><span className="who-ico sm"><Icon name="home" size={28} /></span><h1 className="title big">حلاق للبيت</h1></div>
      {showForm
        ? <VisitForm signed={!!signed} onSent={() => { setWriting(false); void load(); }} />
        : <button className="btn" onClick={() => setWriting(true)}><Icon name="plus" size={20} />طلب جديد</button>}
      {active.map((r) => <RequestView key={r.id} r={r} reload={load} />)}
      {(reqs ?? []).filter((r) => !active.includes(r)).slice(0, 5).map((r) => (
        <div key={r.id} className="card small muted">{when(r.at)} · {r.area} · {r.status === 'done' ? 'خلصت' : 'اتلغى'}</div>
      ))}
    </div>
  );
}

function VisitForm({ signed, onSent }: { signed: boolean; onSent: () => void }) {
  const [forWhom, setFor] = useState<'adult' | 'child' | 'both'>('adult');
  const [people, setPeople] = useState(1);
  const [svcs, setSvcs] = useState<string[]>(['hair']);
  const [day, setDay] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [hour, setHour] = useState('18:00');
  const [area, setArea] = useState<{ name: string; lat: number; lng: number } | null>(null);
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [needPhone, setNeedPhone] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(KEEP) || 'null');
      if (d) { setFor(d.forWhom); setPeople(d.people); setSvcs(d.svcs); setDay(d.day); setHour(d.hour); setArea(d.area); setAddress(d.address); setNotes(d.notes); }
    } catch { /* none */ }
    if (signed) void myProfile().then((p) => { if (p && !p.phone) { setNeedPhone(true); setName(p.full_name); } });
  }, [signed]);
  useEffect(() => {
    try { sessionStorage.setItem(KEEP, JSON.stringify({ forWhom, people, svcs, day, hour, area, address, notes })); } catch { /* ignore */ }
  }, [forWhom, people, svcs, day, hour, area, address, notes]);

  const here = () => navigator.geolocation?.getCurrentPosition(
    (p) => setArea({ name: 'مكاني الحالي', lat: p.coords.latitude, lng: p.coords.longitude }),
    () => setErr('مقدرناش نحدد مكانك. اختار المنطقة.'),
  );
  const toggle = (k: string) => setSvcs((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]));

  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!signed) { location.assign(`/login?as=customer&next=${encodeURIComponent('/visit')}`); return; }
    if (!svcs.length) return setErr('اختار خدمة واحدة على الأقل.');
    if (!area) return setErr('حدد المنطقة.');
    const at = new Date(`${day}T${hour}:00+02:00`);
    if (Number.isNaN(at.getTime())) return setErr('اختار اليوم والساعة.');
    if (needPhone && !PHONE_RE.test(phone)) return setErr('اكتب رقم موبايلك عشان الحلاق يكلمك.');
    setBusy(true);
    try {
      if (needPhone) await call('ensure_profile', { p_name: name || 'عميل', p_phone: phone });
      await call('home_request_create', {
        p_area: area.name, p_address: address, p_lat: area.lat, p_lng: area.lng, p_for: forWhom, p_people: people,
        p_services: svcs, p_at: at.toISOString(), p_notes: notes,
      });
      try { sessionStorage.removeItem(KEEP); } catch { /* ignore */ }
      onSent();
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <form className="grid gap-3" onSubmit={send} noValidate>
      <h2 className="step-title"><span className="step-no num">1</span>الحلاقة لمين؟</h2>
      <div className="seg three">{FOR.map((f) => (
        <button type="button" key={f.k} className={`seg-btn${forWhom === f.k ? ' on' : ''}`} onClick={() => setFor(f.k)} aria-pressed={forWhom === f.k}>
          <Icon name={f.icon} size={26} />{f.label}</button>
      ))}</div>
      <div className="people-pick small-pick" role="group" aria-label="عدد الأفراد">
        <button type="button" className="step" onClick={() => setPeople((n) => Math.max(1, n - 1))} disabled={people <= 1} aria-label="أقل"><Icon name="minus" size={22} /></button>
        <b className="num">{people === 1 ? 'فرد واحد' : `${people} أفراد`}</b>
        <button type="button" className="step" onClick={() => setPeople((n) => Math.min(10, n + 1))} disabled={people >= 10} aria-label="أكتر"><Icon name="plus" size={22} /></button>
      </div>

      <h2 className="step-title"><span className="step-no num">2</span>الخدمات</h2>
      <div className="svc-grid three">{SERVICE_KEYS.map((k) => {
        const on = svcs.includes(k);
        return (
          <button type="button" key={k} className={`svc${on ? ' on' : ''}`} onClick={() => toggle(k)} aria-pressed={on}>
            {on && <span className="svc-check" aria-hidden="true"><Icon name="check" size={14} /></span>}
            <span className="svc-ico" aria-hidden="true"><Icon name={SERVICE_ICON[k]} size={24} /></span><b>{SERVICES[k].name}</b>
          </button>
        );
      })}</div>

      <h2 className="step-title"><span className="step-no num">3</span>امتى؟</h2>
      <div className="row">
        <div className="field flex-1"><label htmlFor="v-day">اليوم</label><input id="v-day" className="input" type="date" value={day} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDay(e.target.value)} /></div>
        <div className="field flex-1"><label htmlFor="v-hour">الساعة</label><input id="v-hour" className="input" type="time" value={hour} onChange={(e) => setHour(e.target.value)} /></div>
      </div>

      <h2 className="step-title"><span className="step-no num">4</span>فين؟</h2>
      <button type="button" className="btn ghost" onClick={here}><Icon name="pin" size={18} />استخدم مكاني</button>
      <div className="area-picker">{CAIRO_AREAS.map((a) => (
        <button type="button" key={a.name} className={`chip${area?.name === a.name ? ' on' : ''}`} onClick={() => setArea({ name: a.name, lat: a.lat, lng: a.lng })}>{a.name}</button>
      ))}</div>
      {area && <span className="small">✓ {area.name}</span>}
      <input className="input" placeholder="العنوان بالتفصيل (بيظهر للحلاق اللي تختاره بس)" value={address} onChange={(e) => setAddress(e.target.value)} aria-label="العنوان" />
      <textarea className="input" rows={3} placeholder="تفاصيل تانية (مثلًا: سن الطفل، نوع القصة...)" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="تفاصيل" />

      {needPhone && <input className="input num" dir="ltr" inputMode="numeric" placeholder="رقم موبايلك 01xxxxxxxxx" value={phone} onChange={(e) => setPhone(onlyDigits(e.target.value, 11))} aria-label="رقم موبايلك" />}
      {!signed && <p className="note warn"><Icon name="user" size={18} /><span>عشان تبعت الطلب لازم تعمل حساب الأول. طلبك هيفضل محفوظ.</span></p>}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn xl" disabled={busy}>{busy ? 'بنبعت...' : signed ? 'ابعت الطلب للحلاقين' : 'اعمل حساب وابعت الطلب'}</button>
      <p className="muted small text-center">الحلاقين اللي بيروحوا البيوت قريب منك هيبعتولك عروض أسعار، وإنت تختار.</p>
    </form>
  );
}

function RequestView({ r, reload }: { r: HomeReq; reload: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const chosen = r.offers.find((o) => o.status === 'accepted');
  const act = (fn: string, args: Record<string, unknown>) => call(fn, args).then(reload).catch((e) => setErr((e as Error).message));
  return (
    <section className="card grid gap-2.5">
      <div className="between"><b>{when(r.at)}</b>
        <span className={`pill ${r.status === 'booked' ? 'ok' : 'warn'}`}>{r.status === 'booked' ? 'اتحجز' : 'مستني عروض'}</span></div>
      <span className="small">{FOR_LABEL[r.for_whom]} · {r.people > 1 ? `${r.people} أفراد` : 'فرد واحد'} · {svcNames(r.services)}</span>
      <span className="muted small"><Icon name="pin" size={14} /> {r.area}{r.address ? ` · ${r.address}` : ''}</span>
      {r.notes && <span className="muted small">«{r.notes}»</span>}
      {err && <p className="err">{err}</p>}

      {r.status === 'open' && (r.offers.length ? (
        <>
          <b>العروض ({r.offers.length})</b>
          {r.offers.map((o) => (
            <div key={o.id} className="offer-row">
              <div className="grid">
                <b>{o.shop}</b>
                <span className="muted small"><Icon name="star" size={13} /> {o.rating_count ? Number(o.rating_avg).toFixed(1) : 'جديد'} · على بعد {o.km} كم</span>
                {o.note && <span className="small">«{o.note}»</span>}
              </div>
              <div className="grid" style={{ justifyItems: 'end', gap: 6 }}>
                <b className="num" style={{ fontSize: 20 }}>{o.price} جنيه</b>
                <button className="btn sm" onClick={() => act('home_choose', { p_offer: o.id })}>اختار العرض ده</button>
              </div>
            </div>
          ))}
        </>
      ) : <div className="empty small"><Icon name="clock" size={22} />مستنيين الحلاقين يبعتوا عروضهم... هنبلغك أول ما يوصل عرض.</div>)}

      {r.status === 'booked' && chosen && (
        <>
          <div className="big-ok"><Icon name="check" size={22} />{chosen.shop} جاي لك · {chosen.price} جنيه</div>
          {chosen.phone && <a className="btn ghost" href={`tel:${chosen.phone}`}><Icon name="phone" size={18} />كلّم الحلاق</a>}
          <HomeChat requestId={r.id} other={chosen.shop} />
        </>
      )}
      <button className="btn sm ghost danger" onClick={async () => { if (await askConfirm('تلغي الطلب ده؟')) void act('home_cancel', { p_request: r.id }); }}>الغي الطلب</button>
    </section>
  );
}
