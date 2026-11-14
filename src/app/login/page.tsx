'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { joinAsWorker, login, registerOwner } from '@/lib/actions';
import { HOME, SERVICES, SERVICE_KEYS } from '@/lib/catalog';
import { PHONE_RE } from '@/lib/format';
import type { ServiceKey } from '@/lib/types';
import Icon from '@/components/Icon';

type Step = 'role' | 'customer' | 'barberType' | 'owner' | 'shop' | 'chairs' | 'prices' | 'worker';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => (h === 0 ? '12 بالليل' : h < 12 ? `${h} ص` : h === 12 ? '12 ظ' : `${h - 12} م`);

export default function StartPage() {
  const router = useRouter();
  const { s, dispatch } = useApp();
  const [step, setStep] = useState<Step>('role');
  const [next, setNext] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  // owner wizard
  const [shopName, setShopName] = useState('');
  const [area, setArea] = useState('');
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locMsg, setLocMsg] = useState('');
  const [iCut, setICut] = useState(true);
  const [barbers, setBarbers] = useState<string[]>(['']);
  const [open, setOpen] = useState(12);
  const [close, setClose] = useState(0);
  const [prices, setPrices] = useState<Record<ServiceKey, string>>(
    Object.fromEntries(SERVICE_KEYS.map((k) => [k, String(SERVICES[k].basePrice)])) as Record<ServiceKey, string>,
  );
  const [code, setCode] = useState('');

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const n = p.get('next');
    const as = p.get('as');
    if (n && n.startsWith('/')) setNext(n);
    if (as === 'customer' || (n && /^\/(s|ticket|q)\//.test(n + '/'))) setStep('customer');
    else if (as === 'barber') setStep('barberType');
  }, []);

  // already signed in → go where they belong
  useEffect(() => {
    if (!s.me.loggedIn) return;
    router.replace(s.me.role === 'barber' ? '/shop' : next ?? '/');
  }, [s.me.loggedIn, s.me.role, next, router]);

  const checkPerson = () => {
    if (!name.trim()) { setErr('اكتب اسمك.'); return false; }
    if (!PHONE_RE.test(phone)) { setErr('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.'); return false; }
    setErr(null);
    return true;
  };

  const go = (st: Step) => { setErr(null); setStep(st); window.scrollTo(0, 0); };

  const submitCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkPerson()) return;
    dispatch((st) => login(st, { name, phone }));
  };

  const submitWorker = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkPerson()) return;
    if (!code.trim()) return setErr('اكتب كود المحل اللي صاحب المحل بعتهولك.');
    const e2 = dispatch((st, r) => joinAsWorker(st, r, { name, phone, code }));
    if (e2) setErr(e2);
  };

  const useGps = () => {
    if (!('geolocation' in navigator)) { setLocMsg('الموبايل ده مش بيدعم تحديد الموقع. هنحدده بعدين.'); return; }
    setLocMsg('بنحدد مكانك...');
    navigator.geolocation.getCurrentPosition(
      (p) => { setLoc({ lat: p.coords.latitude, lng: p.coords.longitude }); setLocMsg('تمام، حددنا مكان المحل.'); },
      () => { setLocMsg('مقدرناش نحدد المكان. تقدر تكمل وتحدده بعدين من الإعدادات.'); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const chairNames = () => (iCut ? [name, ...barbers] : barbers).map((b) => b.trim()).filter(Boolean);

  const finishOwner = () => {
    const list = chairNames();
    if (!list.length) return setErr('لازم يبقى فيه حلاق واحد على الأقل.');
    const p: Partial<Record<ServiceKey, number>> = {};
    for (const k of SERVICE_KEYS) { const v = Number(prices[k]); if (v > 0) p[k] = Math.round(v); }
    // demo: customers' location is fixed in Maadi, so a shop without GPS is placed nearby
    const where = loc ?? { lat: HOME.lat + 0.004, lng: HOME.lng - 0.006 };
    const e2 = dispatch((st, r) => registerOwner(st, r, {
      name, phone,
      shop: { shopName, area, lat: where.lat, lng: where.lng, hours: `${hourLabel(open)} – ${hourLabel(close)}`, barbers: list, ownerChair: iCut ? 0 : null, prices: p },
    }));
    if (e2) setErr(e2);
  };

  const ownerSteps: Step[] = ['owner', 'shop', 'chairs', 'prices'];
  const stepNo = ownerSteps.indexOf(step);

  return (
    <div className="onb">
      <div className="onb-in">
        <Link href="/" className="lp-logo" style={{ justifySelf: 'center' }}><span className="pole" aria-hidden="true" style={{ height: 30, width: 10 }} />احلقلي</Link>

        {stepNo >= 0 && (
          <div className="onb-progress" aria-label={`خطوة ${stepNo + 1} من 4`}>
            {ownerSteps.map((x, i) => <i key={x} className={i <= stepNo ? 'on' : ''} />)}
            <span className="small muted">خطوة {stepNo + 1} من 4</span>
          </div>
        )}

        {step === 'role' && (
          <section className="grid gap-3">
            <h1 className="onb-title">أهلًا بيك! إنت مين؟</h1>
            <button className="role-card" onClick={() => go('customer')}>
              <span className="role-ico" aria-hidden="true"><Icon name="user" size={28} /></span>
              <span><b>أنا زبون</b><span>عايز أحجز دوري عند الحلاق</span></span>
            </button>
            <button className="role-card" onClick={() => go('barberType')}>
              <span className="role-ico" aria-hidden="true"><Icon name="scissors" size={28} /></span>
              <span><b>أنا حلاق</b><span>عندي محل، أو شغال في محل</span></span>
            </button>
          </section>
        )}

        {(step === 'customer' || step === 'owner' || step === 'worker') && (
          <form className="grid gap-3" noValidate onSubmit={step === 'customer' ? submitCustomer : step === 'worker' ? submitWorker : (e) => { e.preventDefault(); if (checkPerson()) go('shop'); }}>
            <h1 className="onb-title">{step === 'customer' ? 'اكتب اسمك ورقمك وخلاص' : step === 'owner' ? 'بياناتك إنت الأول' : 'انضم لمحلك'}</h1>
            <div className="field">
              <label htmlFor="name"><Icon name="user" size={18} />اسمك</label>
              <input id="name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" placeholder="مثلًا: أحمد" />
            </div>
            <div className="field">
              <label htmlFor="phone"><Icon name="phone" size={18} />رقم موبايلك</label>
              <input id="phone" className="input big num" dir="ltr" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} autoComplete="tel" placeholder="01xxxxxxxxx" />
            </div>
            {step === 'worker' && (
              <div className="field">
                <label htmlFor="code"><Icon name="key" size={18} />كود المحل</label>
                <input id="code" className="input big num" dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 8))} placeholder="مثلًا ELOS26" />
                <span className="muted small">صاحب المحل بيلاقيه في «الإعدادات» عنده. للتجربة: صالون الأسطى كوده ELOS26</span>
              </div>
            )}
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn lg" type="submit">{step === 'customer' ? 'يلا نبدأ' : step === 'worker' ? 'انضم للمحل' : 'التالي'}</button>
            {step === 'customer' && <p className="muted small text-center">هنبعتلك رسالة واتساب تأكد بيها رقمك بضغطة واحدة بعد أول حجز.</p>}
            <button type="button" className="btn ghost" onClick={() => go(step === 'customer' ? 'role' : 'barberType')}>رجوع</button>
          </form>
        )}

        {step === 'barberType' && (
          <section className="grid gap-3">
            <h1 className="onb-title">إنت صاحب المحل ولا شغال فيه؟</h1>
            <button className="role-card" onClick={() => go('owner')}>
              <span className="role-ico" aria-hidden="true"><Icon name="store" size={28} /></span>
              <span><b>صاحب المحل</b><span>هسجّل المحل والكراسي والأسعار</span></span>
            </button>
            <button className="role-card" onClick={() => go('worker')}>
              <span className="role-ico" aria-hidden="true"><Icon name="pole" size={28} /></span>
              <span><b>حلاق شغال في محل</b><span>معايا كود من صاحب المحل</span></span>
            </button>
            <button className="btn ghost" onClick={() => go('role')}>رجوع</button>
          </section>
        )}

        {step === 'shop' && (
          <form className="grid gap-3" noValidate onSubmit={(e) => { e.preventDefault(); if (!shopName.trim()) return setErr('اكتب اسم المحل.'); go('chairs'); }}>
            <h1 className="onb-title">بيانات المحل</h1>
            <div className="field">
              <label htmlFor="sname">اسم المحل</label>
              <input id="sname" className="input big" value={shopName} onChange={(e) => setShopName(e.target.value)} placeholder="مثلًا: صالون النور" />
            </div>
            <div className="field">
              <label htmlFor="area">العنوان</label>
              <input id="area" className="input big" value={area} onChange={(e) => setArea(e.target.value)} placeholder="الشارع والمنطقة" />
            </div>
            <div className="card grid gap-2">
              <b>مكان المحل على الخريطة</b>
              <span className="muted small">لو إنت في المحل دلوقتي، دوس الزرار وهنحدده بالـ GPS.</span>
              <button type="button" className="btn ghost" onClick={useGps}>أنا في المحل دلوقتي، حدد المكان</button>
              {locMsg && <span className="small" role="status">{locMsg}</span>}
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn lg" type="submit">التالي</button>
            <button type="button" className="btn ghost" onClick={() => go('owner')}>رجوع</button>
          </form>
        )}

        {step === 'chairs' && (
          <form className="grid gap-3" noValidate onSubmit={(e) => { e.preventDefault(); if (!chairNames().length) return setErr('لازم يبقى فيه حلاق واحد على الأقل.'); go('prices'); }}>
            <h1 className="onb-title">مين بيحلق في المحل؟</h1>
            <label className="check">
              <input type="checkbox" checked={iCut} onChange={(e) => setICut(e.target.checked)} />
              <span>أنا بحلق كمان ({name || 'إنت'})</span>
            </label>
            {barbers.map((b, i) => (
              <div key={i} className="row">
                <input className="input big" aria-label={`اسم الحلاق ${i + 1}`} value={b} placeholder="اسم الحلاق" onChange={(e) => setBarbers((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))} />
                {barbers.length > 1 && <button type="button" className="btn sm danger" onClick={() => setBarbers((cur) => cur.filter((_, j) => j !== i))} aria-label="امسح"><Icon name="x" size={18} /></button>}
              </div>
            ))}
            <button type="button" className="btn ghost" onClick={() => setBarbers((cur) => [...cur, ''])}>+ ضيف حلاق</button>
            <p className="muted small">كل حلاق ليه كرسي. الصنايعية يقدروا بعدين يدخلوا بكود المحل ويشوفوا شغلهم.</p>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn lg" type="submit">التالي</button>
            <button type="button" className="btn ghost" onClick={() => go('shop')}>رجوع</button>
          </form>
        )}

        {step === 'prices' && (
          <form className="grid gap-3" noValidate onSubmit={(e) => { e.preventDefault(); finishOwner(); }}>
            <h1 className="onb-title">المواعيد والأسعار</h1>
            <div className="row">
              <div className="field flex-1">
                <label htmlFor="open">بتفتح الساعة</label>
                <select id="open" className="input big" value={open} onChange={(e) => setOpen(Number(e.target.value))}>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select>
              </div>
              <div className="field flex-1">
                <label htmlFor="close">بتقفل الساعة</label>
                <select id="close" className="input big" value={close} onChange={(e) => setClose(Number(e.target.value))}>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select>
              </div>
            </div>
            <div className="card grid gap-2">
              <b>أسعارك (بالجنيه)</b>
              {SERVICE_KEYS.map((k) => (
                <label key={k} className="price-row">
                  <span>{SERVICES[k].name}</span>
                  <input className="input num" dir="ltr" inputMode="numeric" value={prices[k]} onChange={(e) => setPrices((p) => ({ ...p, [k]: e.target.value.replace(/\D/g, '').slice(0, 4) }))} aria-label={`سعر ${SERVICES[k].name}`} />
                </label>
              ))}
              <span className="muted small">سيب الخانة فاضية لو مش بتعمل الخدمة دي.</span>
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn lg" type="submit">خلّصت، افتح المحل</button>
            <button type="button" className="btn ghost" onClick={() => go('chairs')}>رجوع</button>
          </form>
        )}
      </div>
    </div>
  );
}
