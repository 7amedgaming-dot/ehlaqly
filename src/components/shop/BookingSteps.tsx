'use client';
import type { Dispatch, SetStateAction } from 'react';
import { fmtNum, uiLocale } from '@/lib/i18n';
import { usePrefs } from '@/lib/prefs-context';
import { BOOK_STEPS, canReach, type BookStep } from '@/lib/booking-steps';
import { MAX_PEOPLE, SERVICE_ICON, STYLES, styleName } from '@/lib/catalog';
import { onlyDigits } from '@/lib/format';
import { myProfile } from '@/lib/sb';
import Icon from '@/components/Icon';
import TermsCheck from '@/components/TermsCheck';
import SignInSheet from '@/components/SignInSheet';
import GuestCodeSheet from '@/components/GuestCodeSheet';
import { BarberAvatar, type Barber } from '@/components/Favorites';

export type BookingSvc = { key: string; name: string; duration_min: number; price: number; category?: string | null };
export type BookingLook = { style: string; note: string };
export type BookingBundle = { id: string; name: string; services: string[]; price: number; regular: number };
export type BookingOption = { key: string; name: string; price: number };
export type BookingSlot = { at: string; state: 'available' | 'full' | string };

const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const dayName = (d: Date, i: number) => (i === 0 ? 'النهارده' : i === 1 ? 'بكرة' : d.toLocaleDateString(uiLocale(), { weekday: 'long', timeZone: 'Africa/Cairo' }));
const hm = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

export type BookingStepsProps = {
  step: BookStep;
  goStep: (n: BookStep) => void;
  when: 'now' | 'later';
  setWhen: (w: 'now' | 'later') => void;
  chosenSlotAvailable: boolean;
  people: number;
  resize: (n: number) => void;
  active: number;
  setActive: (i: number) => void;
  orders: string[][];
  setMembers: Dispatch<SetStateAction<string[][]>>;
  looks: BookingLook[];
  setLooks: Dispatch<SetStateAction<BookingLook[]>>;
  extras: { bundles: BookingBundle[]; options: BookingOption[] };
  bySvc: Map<string, BookingSvc>;
  bundleFor: (services: string[]) => BookingBundle | undefined;
  svcGroups: { name: string | null; items: BookingSvc[] }[];
  toggle: (k: string) => void;
  barbers: Barber[];
  chosen: Barber | undefined;
  tied: string | undefined;
  fits: (barber: Barber, services: string[]) => boolean;
  visitDow: number;
  chooseBarber: (chairId: string | null) => void;
  qs: { now_open: boolean; wait_min: number; reason?: string | null; limit?: number | null } | null;
  shop: { is_open: boolean; hours: string; mode?: 'simple' | 'system' };
  opens: string | null;
  days: Date[];
  day: number;
  setDay: (i: number) => void;
  at: string | null;
  setAt: (at: string | null) => void;
  currentSlots: { slots: BookingSlot[]; next?: string | null } | null | undefined;
  slots: BookingSlot[] | undefined;
  nextSlot: string | null | undefined;
  setSlotRetry: Dispatch<SetStateAction<number>>;
  minutes: number;
  selectedDay: Date | undefined;
  choices: { linked: string[]; chairId: string | null; barber: Barber | undefined }[];
  prices: number[];
  visitMin: number;
  endsAt: string | null;
  total: number;
  signedIn: boolean;
  setSignedIn: (v: boolean) => void;
  needPhone: boolean;
  setNeedPhone: (v: boolean) => void;
  name: string;
  setName: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  agree: boolean;
  setAgree: (v: boolean) => void;
  setSignIn: (v: boolean) => void;
  signIn: boolean;
  codeFor: string | null;
  setCodeFor: (v: string | null) => void;
  err: string | null;
  setErr: (v: string | null) => void;
  busy: boolean;
  send: () => Promise<void | string>;
};

export function BookingSteps(p: BookingStepsProps) {
  // numbers follow prefs.lang (not <html lang>) so the server-rendered page hydrates in English too
  const { t, prefs } = usePrefs();
  const n = (x: number) => fmtNum(x, prefs.lang);
  const {
    step, goStep, when, setWhen, chosenSlotAvailable, people, resize, active, setActive,
    orders, setMembers, looks, setLooks, extras, bySvc, bundleFor, svcGroups, toggle,
    barbers, chosen, tied, fits, visitDow, chooseBarber, qs, shop, opens, days, day, setDay,
    at, setAt, currentSlots, slots, nextSlot, setSlotRetry, minutes, selectedDay, choices,
    prices, visitMin, endsAt, total, signedIn, setSignedIn, needPhone, setNeedPhone,
    name, setName, phone, setPhone, agree, setAgree, setSignIn, signIn, codeFor, setCodeFor,
    err, setErr, busy, send,
  } = p;

  return (
    <>
      <ol className="book-steps" aria-label={t('خطوات الحجز')}>
        {BOOK_STEPS.map((x) => {
          const open = canReach(x.n, { when, slotOk: chosenSlotAvailable });
          return (
            <li key={x.n}>
              <button type="button" className={`book-step${step === x.n ? ' on' : ''}${step > x.n ? ' done' : ''}`} disabled={!open}
                aria-current={step === x.n ? 'step' : undefined} onClick={() => goStep(x.n)}>
                <span className="num">{step > x.n ? '✓' : n(x.n)}</span>{t(x.label)}
              </button>
            </li>
          );
        })}
      </ol>
      {step === 1 && (<>
      <section className="card booking-options grid gap-3">
      <details className="opt-fold" open={people > 1 || undefined}>
      <summary><span className="step-title">{t('كام فرد؟')} <span className="muted small">{t('(اختياري)')}</span></span>
        <span className="muted small">{people === 1 ? t('فرد واحد') : people === 2 ? t('فردين') : t('{people} أفراد', { people })}</span></summary>
      <div className="people-pick" role="group" aria-label={t('عدد الأفراد')}>
        <button className="step" onClick={() => resize(people - 1)} disabled={people <= 1} aria-label={t('أقل')}><Icon name="minus" size={26} /></button>
        <div className="people-mid">
          <span className="people-icons" aria-hidden="true">{Array.from({ length: people }, (_, i) => <Icon key={i} name="user" size={22} />)}</span>
          <b className="num">{people === 1 ? t('فرد واحد') : people === 2 ? t('فردين') : t('{people} أفراد', { people })}</b>
        </div>
        <button className="step" onClick={() => resize(people + 1)} disabled={people >= MAX_PEOPLE} aria-label={t('أكتر')}><Icon name="plus" size={26} /></button>
      </div>
      </details>
      {people > 1 && (
        <div className="person-tabs" role="tablist">
          {orders.map((_, i) => (
            <button key={i} role="tab" aria-selected={active === i} className={`person-tab${active === i ? ' on' : ''}`} onClick={() => setActive(i)}>
              <Icon name="user" size={18} />{t('الفرد')} {i + 1}{orders[i].length ? ' ✓' : ''}
            </button>
          ))}
        </div>
      )}

      <h2 className="step-title">{people > 1 ? t('خدمات الفرد {v0}', { v0: active + 1 }) : t('اختار الخدمات')}</h2>
      {extras.bundles.length > 0 && (
        <div className="grid gap-2">
          <h3 className="small muted">{t('باقات بسعر أقل')}</h3>
          <div className="svc-grid customer-services">
            {extras.bundles.filter((b) => b.services.every((k) => bySvc.has(k))).map((b) => {
              const on = bundleFor(orders[active] ?? [])?.id === b.id;
              return (
                <button key={b.id} className={`svc${on ? ' on' : ''}`} aria-pressed={on}
                  onClick={() => setMembers((cur) => cur.map((m, i) => (i === active ? (on ? [] : [...b.services]) : m)))}>
                  {on && <span className="svc-check" aria-hidden="true"><Icon name="check" size={14} /></span>}
                  <span className="svc-ico" aria-hidden="true"><Icon name="ticket" size={24} /></span>
                  <b>{b.name}</b>
                  <span className="small muted">{b.services.map((k) => t(bySvc.get(k)?.name ?? k)).join(' + ')}</span>
                  <span className="num">{n(b.price)} {t('جنيه')}{b.regular > b.price ? <s className="muted"> {n(b.regular)}</s> : null}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {svcGroups.map((g) => (
        <div key={g.name ?? '-'} className="grid gap-2">
          {svcGroups.length > 1 && <h3 className="small muted">{g.name ?? t('خدمات تانية')}</h3>}
          <div className="svc-grid customer-services">
            {g.items.map((sv) => {
              const on = orders[active]?.includes(sv.key);
              return (
                <button key={sv.key} className={`svc${on ? ' on' : ''}`} onClick={() => toggle(sv.key)} aria-pressed={on}>
                  {on && <span className="svc-check" aria-hidden="true"><Icon name="check" size={14} /></span>}
                  <span className="svc-ico" aria-hidden="true"><Icon name={SERVICE_ICON[sv.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={24} /></span>
                  <b>{t(sv.name)}</b>
                  <span className="num">{n(sv.price)} {t('جنيه')} · {t('حوالي {min} دقيقة', { min: sv.duration_min })}</span>
                  {extras.options.some((o) => o.key === sv.key) && (
                    <span className="small muted">{t('إضافات في المحل:')} {extras.options.filter((o) => o.key === sv.key).map((o) => `${o.name} +${o.price}`).join('، ')}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <button type="button" className="btn ghost sm" onClick={() => {
        setMembers((current) => current.map((services, index) => index === active ? [] : services));
        setLooks((current) => current.map((look, index) => index === active ? { style: '', note: '' } : look));
      }}>{t('تخطي اختيار الخدمة')}</button>
      {!orders[active]?.length && <span className="muted small">{t('الخدمة تتحدد في المحل')}</span>}

      {orders[active]?.some((k) => ['hair', 'both', 'kids', 'beard'].includes(k)) && (
        <details className="opt-fold style-pick" open={!!(looks[active]?.style || looks[active]?.note) || undefined}>
          <summary><b className="row"><Icon name="scissors" size={18} />{t('شكل القصة')}{people > 1 ? t(' للفرد {v0}', { v0: active + 1 }) : ''} <span className="muted small">{t('(اختياري)')}</span></b>
            {looks[active]?.style && <span className="pill app">{styleName(looks[active].style)}</span>}</summary>
          <div className="style-grid">
            {STYLES.filter((st) => (st.beard ? orders[active].some((k) => k === 'beard' || k === 'both') : orders[active].some((k) => k !== 'beard'))).map((st) => {
              const on = looks[active]?.style === st.key;
              return (
                <button key={st.key} type="button" className={`style-chip${on ? ' on' : ''}`} aria-pressed={on}
                  onClick={() => setLooks((cur) => cur.map((l, i) => (i === active ? { ...l, style: on ? '' : st.key } : l)))}>
                  <b>{t(st.name)}</b><span>{st.en}</span>
                </button>
              );
            })}
          </div>
          <input className="input" maxLength={200} placeholder={t('ملاحظة للحلاق (مثلاً: خفيف من فوق، سيب الطول)')} aria-label={t('ملاحظة للحلاق (مثلاً: خفيف من فوق، سيب الطول)')} value={looks[active]?.note ?? ''}
            onChange={(e) => setLooks((cur) => cur.map((l, i) => (i === active ? { ...l, note: e.target.value } : l)))} />
        </details>
      )}

      {barbers.length > 1 && (
        <details className="opt-fold" open={!!chosen || undefined}>
          <summary><span className="step-title">{t('عايز حلاق معيّن؟')} <span className="muted small">{t('(اختياري)')}</span></span>
            <span className="muted small">{chosen ? chosen.barber : t('أي حلاق')}</span></summary>
          <div className="barber-pick" role="radiogroup" aria-label={t('الحلاق')}>
            <button type="button" role="radio" aria-checked={!chosen} disabled={!!tied} className={`barber-opt${!chosen ? ' on' : ''}`} onClick={() => chooseBarber(null)}>
              <span className="barber-ava empty" style={{ width: 44, height: 44 }} aria-hidden="true"><Icon name="users" size={22} /></span><b>{t('أي حلاق')}</b><span className="muted small">{t('أسرع دور')}</span>
            </button>
            {barbers.map((b) => {
              const ok = fits(b, orders[active] ?? []);
              return (
                <button type="button" key={b.chair_id} role="radio" aria-checked={chosen?.chair_id === b.chair_id} disabled={(!ok || (!!tied && tied !== b.chair_id)) && chosen?.chair_id !== b.chair_id}
                  className={`barber-opt${chosen?.chair_id === b.chair_id ? ' on' : ''}`} onClick={() => chooseBarber(b.chair_id)}>
                  <BarberAvatar b={b} size={44} /><b>{b.barber}</b>
                  <span className="muted small">{!ok ? (b.days_off.includes(visitDow) ? t('إجازة اليوم ده') : t('مش بيعمل الخدمة دي')) : b.skills[0] ?? t('متاح')}</span>
                </button>
              );
            })}
          </div>
          {tied && chosen ? <span className="muted small">{t('الخدمة دي بيعملها')} {chosen.barber}{t('، فالحجز معاه.')}</span>
            : chosen && <span className="muted small">{t('لو اخترت حلاق معيّن، ممكن تستنى أكتر لحد ما يفضى.')}</span>}
        </details>
      )}

      </section>
      <button type="button" className="btn xl" onClick={() => goStep(2)}>{t('التالي: الميعاد')}</button>
      </>)}
      {step === 2 && (<>
      <h2 className="step-title">{t('عايز تروح امتى؟')}</h2>
      <div className="seg two">
        <button type="button" className={`seg-btn${when === 'now' ? ' on' : ''}`} disabled={!(qs ? qs.now_open : shop.is_open)} onClick={() => setWhen('now')} aria-pressed={when === 'now'}>
          <Icon name="walk" size={24} />{t('أقرب دور')}<span className="muted small">{!shop.is_open ? opens ?? t('المحل مقفول')
            : qs?.reason === 'busy' ? t('زحمة: الانتظار أكتر من {limit} دقيقة', { limit: qs.limit ?? 0 }) : t('أول دور')}</span></button>
        <button type="button" className={`seg-btn${when === 'later' ? ' on' : ''}`} onClick={() => setWhen('later')} aria-pressed={when === 'later'}>
          <Icon name="clock" size={24} />{t('ميعاد محدد')}<span className="muted small">{t('اختار يوم وساعة')}</span></button>
      </div>
      {when === 'now' && qs && qs.now_open && (
        <div className="wait-card" role="status">
          <Icon name="clock" size={22} />
          <span className="grid"><b>{qs.wait_min > 0 ? t('أقرب دور متوقع: {min} دقيقة', { min: qs.wait_min }) : t('أقرب دور متوقع: دلوقتي')}</b>
            <span className="small">{t('تقديري، بيتغيّر حسب الدور في المحل.')}</span></span>
        </div>
      )}
      {when === 'later' && (
        <div className="grid gap-2">
          <div className="day-pick">{days.map((dd, i) => (
            <button type="button" key={i} className={`day-btn${day === i ? ' on' : ''}`} onClick={() => { setDay(i); setAt(null); }}>
              <b>{dayName(dd, i)}</b><span className="num small">{dd.toLocaleDateString(uiLocale(), { day: 'numeric', month: 'numeric', timeZone: 'Africa/Cairo' })}</span>
            </button>
          ))}</div>
          {currentSlots === null ? <div className="row small" role="status">{t('تعذر تحميل المواعيد.')}
            <button type="button" className="btn ghost sm" onClick={() => setSlotRetry((revision) => revision + 1)}>{t('حاول تاني')}</button></div>
            : !slots ? <div className="muted small" role="status">{t('بنشوف المواعيد الفاضية...')}</div>
            : slots.length ? (
              <div className="slot-grid">{slots.map((s) => {
                const label = s.state === 'available' ? t('متاح') : s.state === 'full' ? t('محجوز بالكامل') : t('غير متاح');
                return (
                  <button type="button" key={s.at} className={`slot ${s.state}${at === s.at ? ' on' : ''}`} disabled={s.state !== 'available'} onClick={() => setAt(s.at)} aria-pressed={at === s.at}>
                    <span className="num">{hm(s.at)}</span><small>{label}</small>
                  </button>
                );
              })}</div>
            ) : null}
          {slots && !slots.some((slot) => slot.state === 'available') && (
            <div className="grid gap-2">
              <span className="muted small">{t('مفيش مواعيد فاضية اليوم ده. اختار يوم تاني.')}</span>
              {nextSlot && <button type="button" className="btn ghost sm" onClick={() => {
                const index = days.findIndex((date) => dayKey(date) === dayKey(new Date(nextSlot)));
                if (index >= 0) { setDay(index); setAt(nextSlot); }
              }}>{t('أقرب موعد متاح')} · {new Date(nextSlot).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' })}</button>}
            </div>
          )}
          <span className="muted small">{t('الميعاد بياخد')} {minutes || 30} {t('دقيقة للخدمة + 5 دقايق، وبعده بيبدأ الميعاد اللي بعده. مواعيد المحل:')} {shop.hours || t('كلّم المحل')}.</span>
        </div>
      )}
      <div className="actions two">
        <button type="button" className="btn ghost" onClick={() => goStep(1)}>{t('رجوع')}</button>
        <button type="button" className="btn" disabled={!canReach(3, { when, slotOk: chosenSlotAvailable })} onClick={() => goStep(3)}>
          {when === 'later' && !at ? t('اختار الساعة') : t('التالي: التأكيد')}</button>
      </div>
      </>)}
      {step === 3 && (<>
      <h2 className="step-title">{t('راجع الحجز')}</h2>
      <div className="summary">
        <div className="sum-row"><span>{t('الميعاد')}</span><b>{when === 'now' ? t('دلوقتي · أول دور') : at && selectedDay ? t('{v0} الساعة {v1}', { v0: dayName(selectedDay, day), v1: hm(at) }) : t('لسه ما اخترتش')}</b></div>
        {orders.map((m, i) => (
          <div key={i} className="picked-line">
            {people > 1 && <b>{t('الفرد')} {i + 1}</b>}
            {m.length ? m.map((k) => <span key={k}>{t(bySvc.get(k)?.name)}</span>) : <span className="muted">{t('الخدمة تتحدد في المحل')}</span>}
            {choices[i]?.barber && <span className="pill">{choices[i].barber?.barber}</span>}
            {looks[i]?.style && <span className="pill app">{styleName(looks[i].style)}</span>}
            <b className="num">{m.length ? `${n(prices[i])} ${t('جنيه')}` : t('السعر يتحدد في المحل')}</b>
          </div>
        ))}
        <div className="sum-row"><span>{t('المدة')}</span><b className="num">{visitMin
          ? (endsAt && at ? t('{min} دقيقة · من {from} لحد {to}', { min: visitMin, from: hm(at), to: hm(endsAt) }) : t('حوالي {min} دقيقة', { min: visitMin }))
          : t('بتتحدد مع الحلاق')}</b></div>
        <div className="sum-row"><span>{t('الإجمالي')}</span><b className="num">{orders.every((m) => m.length > 0) ? `${n(total)} ${t('جنيه')}` : total ? `${n(total)} ${t('جنيه')} + ${t('السعر يتحدد في المحل')}` : t('السعر يتحدد في المحل')}</b></div>
        {(!signedIn || needPhone) && (
          <div className="grid gap-2">
            <span className="small">{t('من غير كلمة سر. المحل بيكلمك على الرقم ده.')}</span>
            <div className="field"><label htmlFor="bk-name">{t('اسمك')}</label><input id="bk-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" /></div>
            <div className="field"><label htmlFor="bk-phone">{t('رقم موبايلك')}</label><input id="bk-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(onlyDigits(e.target.value, 11))} autoComplete="tel" /></div>
            {!signedIn && <TermsCheck id="bk-terms" checked={agree} onChange={setAgree} />}
            {!signedIn && <button type="button" className="link-btn small" style={{ justifySelf: 'start' }} onClick={() => setSignIn(true)}>{t('عندك حساب؟ ادخل')}</button>}
          </div>
        )}
        {codeFor && <GuestCodeSheet phone={codeFor} onClose={() => setCodeFor(null)}
          onDone={() => { setCodeFor(null); void send(); }}
          onHasAccount={(message) => { setCodeFor(null); setErr(message); setSignIn(true); }} />}
        {signIn && <SignInSheet onClose={() => setSignIn(false)} onIn={() => {
          setSignIn(false); setSignedIn(true);
          void myProfile().then((p) => { if (p) { setName(p.full_name ?? ''); setPhone(p.phone ?? ''); setNeedPhone(!p.phone); } }).catch(() => {});
        }} />}
        <p className="note"><Icon name="bell" size={18} /><span>{when === 'later'
          ? t('الطلب بيروح للحلاق يأكد الميعاد. رقم دورك بيظهر قبل ميعادك بربع ساعة.')
          : shop.mode === 'simple'
            ? t('الطلب بيروح للحلاق على موبايله. لما يقبل هيظهرلك رقمك، والمحل هيكلمك على رقمك.')
            : t('الطلب بيروح للحلاق يأكده. رقم الدور ووقتك بيظهروا بعد ما يقبل.')}</span></p>
        <p className="note" data-booking-rule><Icon name="alert" size={18} /><span>{t('لو مش هتقدر تيجي، الغي الحجز من «حجوزاتي». لو اتسجّل إنك ماجيتش في 3 حجوزات خلال 30 يوم، الحجز بيقف 7 أيام.')}</span></p>
        {err && <p className="err" role="alert">{t(err)}</p>}
        <button className="btn xl" onClick={send} disabled={busy || (when === 'later' && !chosenSlotAvailable)}>
          {busy ? t('بنبعت الطلب...') : when === 'later' && !at ? t('اختار الساعة') : t('تأكيد الحجز')}
        </button>
        <p className="muted small text-center">{t('الحجز ببلاش. بتدفع للحلاق بعد ما تخلص.')}</p>
        <button type="button" className="btn ghost" onClick={() => goStep(2)}>{t('رجوع')}</button>
      </div>
      </>)}
    </>
  );
}
