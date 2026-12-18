import { useCallback, useEffect, useRef, useState } from 'react';
import { call, myProfile, sb } from '@/lib/sb';
import Icon from '@/components/Icon';
import { formatPlanEgp, PLAN_COPY } from '@/lib/catalog';
import { launchOffer, PLAN_QUESTIONS, planLabel, staffText, ticketsText, type PublicPlan } from '@/lib/plans';
import type { PlanKey } from '@/lib/types';
import { useIosApp, useNative } from '@/lib/useNative';
import { onlyPhone } from '@/lib/format';
import { useT } from '@/lib/prefs-context';
import { lpTakeSource } from '@/lib/lp';
import ShopPlace, { EMPTY_PLACE, placeReady, type Place } from '@/components/barber/ShopPlace';
import { JOIN_RESULT, JOIN_STATUS, staffInviteInput, type JoinRequest, type JoinResult } from '@/components/barber/staff-join';

/** The plans with prices, from the database (plans_public): the only place prices live. */
function usePublicPlans(enabled = true) {
  const [plans, setPlans] = useState<PublicPlan[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (enabled) call<PublicPlan[]>('plans_public').then(setPlans).catch(() => setFailed(true)); }, [enabled]);
  return { plans, failed };
}

/** Tier cards: what each tier is for, its price and monthly customers. Loads the plans unless given them. */
function TierPick({ value, onPick, loaded }: { value: PlanKey; onPick: (k: PlanKey) => void; loaded?: { plans: PublicPlan[] | null; failed: boolean } }) {
  const t = useT();
  const own = usePublicPlans(!loaded);
  const { plans, failed } = loaded ?? own;
  const native = useNative();
  const ios = useIosApp();
  if (!plans) return <div className="empty small" aria-busy={!failed}>{failed ? t('مقدرناش نجيب الباقات. جرّب تاني.') : t('بنجيب الباقات...')}</div>;
  return (
    <div className="tier-pick">
      {/* the free trial picks among the plans in the public offer (not System, which is bought) */}
      {[...plans].filter((p) => p.public_offer !== false && !p.signup_hidden).reverse().map((p) => (
        <button type="button" key={p.key} className={`tier-card${value === p.key ? ' on' : ''}`} onClick={() => onPick(p.key)} aria-pressed={value === p.key}>
          <span className="tier-no row" style={{ gap: 6 }}>{p.icon && <Icon name={p.icon} size={16} />}{planLabel(p)}</span>
          <b>{t(p.name)}</b>
          {ios === false && !native && <span className="tier-price num">{p.month.list_egp ? <><s className="muted small">{formatPlanEgp(p.month.list_egp)}</s> </> : null}{formatPlanEgp(p.month.egp)} <span className="muted small">{t('في الشهر')}</span></span>}
          {ios === false && !native && launchOffer(p) && <span className="pill ok" style={{ justifySelf: 'start' }}>{launchOffer(p)}</span>}
          <span className="small">{ticketsText(p)}</span>
          {staffText(p) && <span className="small">{staffText(p)}</span>}
          <span className="muted small">{p.description ? t(p.description) : PLAN_COPY[p.key]?.blurb}</span>
        </button>
      ))}
    </div>
  );
}

const REGISTER_EMPTY = { shop: '', name: '', phone: '' };

/**
 * Quick sign-up (R9.6) in 3 steps (Ehlaqly 2.0): 1 the shop and the person, 2 the place (the shop
 * opens here), 3 the plan for the free period, picked by a question. The shop name and area stay in
 * the current tab. The rest (photos, services, hours, team) is finished later from the desk checklist.
 */
function RegisterShop({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [f, setF] = useState(REGISTER_EMPTY);
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [place, setPlace] = useState<Place>(EMPTY_PLACE);
  const [far, setFar] = useState<string | null>(null);   // #304: the pin is outside the governorate; the barber confirms
  const [created, setCreated] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanKey | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);

  useEffect(() => {
    let active = true;
    void sb().auth.getSession().then(({ data }) => {
      if (!active || !data.session) return;
      const key = `ehlaqly:register-shop:${data.session.user.id}`;
      try {
        localStorage.removeItem('ehlaqly:draft:register-shop');
        localStorage.removeItem('ehlaqly:draft:register-shop-point');
        // Location 2.0: the whole draft (shop, step, governorate, city, address, pin) survives a reload in this tab
        const draft = JSON.parse(sessionStorage.getItem(key) ?? '{}') as { shop?: string; address?: string; step?: number; place?: Partial<Place> } | null;
        setF((cur) => ({ ...cur, shop: cur.shop || (typeof draft?.shop === 'string' ? draft.shop.slice(0, 80) : '') }));
        if (typeof draft?.address === 'string') setPlace((cur) => ({ ...cur, address: cur.address || draft.address!.slice(0, 200) }));
        const dp = draft?.place;
        if (dp && typeof dp === 'object') setPlace((cur) => ({ ...cur,
          governorate: typeof dp.governorate === 'string' ? dp.governorate : cur.governorate,
          city: typeof dp.city === 'number' ? dp.city : cur.city,
          point: dp.point && Number.isFinite(dp.point.lat) && Number.isFinite(dp.point.lng) ? { lat: dp.point.lat, lng: dp.point.lng } : cur.point,
          source: dp.source === 'gps' || dp.source === 'map' ? dp.source : cur.source,
          accuracy: typeof dp.accuracy === 'number' ? dp.accuracy : cur.accuracy }));
        if (draft?.step === 2 && typeof draft.shop === 'string' && draft.shop.trim().length >= 2) setStep(2);
      } catch { /* storage unavailable */ }
      setDraftKey(key);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!draftKey) return;
    try {
      if (f.shop || place.address || place.city) sessionStorage.setItem(draftKey, JSON.stringify({ shop: f.shop, address: place.address, step,
        place: { governorate: place.governorate, city: place.city, point: place.point, source: place.source, accuracy: place.accuracy } }));
      else sessionStorage.removeItem(draftKey);
    } catch { /* storage unavailable */ }
  }, [draftKey, f.shop, place, step]);

  useEffect(() => {
    let active = true;
    void myProfile().then((p) => {
      if (active && p) setF((cur) => ({ ...cur, name: cur.name || p.full_name, phone: cur.phone || p.phone || '' }));
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const set = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = key === 'phone' ? onlyPhone(e.target.value) : e.target.value;
    setF((cur) => ({ ...cur, [key]: value }));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!place.city) return setErr(t('اختار المحافظة والمدينة.'));
    if (place.address.trim().length < 3) return setErr(t('اكتب عنوان المحل بالتفصيل.'));
    if (!place.point || !place.source) return setErr(t('حط الـ pin على مكان محلك بالظبط.'));
    const point = place.point;
    setBusy(true);
    try {
      // #304: the pin is checked before the shop exists; outside the governorate needs the barber's OK
      const issue = await call<string | null>('place_issue', { p_city: place.city, p_lat: point.lat, p_lng: point.lng });
      if (issue === 'default') { setBusy(false); return setErr(t('حط الـ pin على مكان محلك بالظبط.')); }
      if (issue === 'outside_egypt') { setBusy(false); return setErr(t('مكان المحل لازم يكون جوه مصر.')); }
      if (issue === 'far' && far === null) { setBusy(false); return setFar(t('الـ pin مش في المحافظة اللي اخترتها. اتأكد إنه على محلك.')); }
      // Location 2.0: the shop and its checked place in one step; the server checks the pin again (no default point,
      // inside the governorate, a far pin only with the barber's OK → the team reviews it before customers see it)
      const id = (await call<{ shop: string; status: string }>('register_shop', {
        p_name: f.name.trim(), p_phone: f.phone, p_shop_name: f.shop.trim(), p_city: place.city, p_address: place.address.trim(),
        p_lat: point.lat, p_lng: point.lng, p_source: place.source, p_accuracy: place.accuracy, p_confirm_far: issue === 'far',
      })).shop;
      try { if (draftKey) sessionStorage.removeItem(draftKey); } catch { /* storage unavailable */ }
      // LP3-01: the landing utm/ref tags this tab came with; a failure never blocks opening the shop
      const source = lpTakeSource();
      if (source) void call('shop_set_signup_source', { p_shop: id, p_source: source }).catch(() => {});
      setCreated(id);
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const choose = async (key: PlanKey) => {
    if (!created) return;
    setPlan(key); setBusy(true); setErr(null);
    try { await call('shop_choose_tier', { p_shop: created, p_plan: key }); onDone(); }
    catch (e) { setErr((e as Error).message); setPlan(null); }
    finally { setBusy(false); }
  };
  const next = (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (f.shop.trim().length < 2) return setErr(t('اكتب اسم المحل.'));
    if (f.name.trim().length < 2) return setErr(t('اكتب اسمك.'));
    if (!f.phone) return setErr(t('اكتب رقم التواصل.'));
    setStep(2);
  };
  const steps = [t('بيانات المحل'), t('مكان المحل'), t('اختيار الباقة')];
  const at = created ? 3 : step;
  const progress = (
    <div className="grid gap-1">
      <div className="onb-progress" aria-hidden="true">{steps.map((_, i) => <i key={i} className={i < at ? 'on' : undefined} />)}</div>
      <span className="small muted" role="status">{t('خطوة {v0} من {v2}: {v1}', { v0: at, v1: steps[at - 1], v2: 3 })}</span>
    </div>
  );

  // step 3: the plan, picked by a question; can be changed later from «الاشتراك»
  if (created) return (
    <section className="card grid gap-3 reg-shop" style={{ maxWidth: 760 }}>
      {progress}
      <h1 className="h3">{t('محلك اتفتح. اختار باقتك')}</h1>
      <PlanByQuestion busy={busy} chosen={plan} onChoose={(k) => void choose(k)} onLater={onDone} />
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );

  // step 2: where the shop is; opening the shop happens here
  if (step === 2) return (
    <form className="card grid gap-3 reg-shop" onSubmit={submit} style={{ maxWidth: 640 }}>
      {progress}
      <h1 className="h3">{t('محلك فين؟')}</h1>
      <ShopPlace value={place} permission="shop" onChange={(p) => { setPlace(p); setFar(null); setErr(null); }} />
      {far && <p className="note warn" role="alert"><Icon name="alert" size={18} /><span>{far} {t('لو متأكد دوس «افتح محلك» تاني.')}</span></p>}
      {err && <p className="err" role="alert">{t(err)}</p>}
      <div className="actions two">
        <button className="btn lg" disabled={busy || !placeReady(place)}>{t(busy ? 'بنفتح محلك...' : 'افتح محلك')}</button>
        <button type="button" className="btn ghost lg" disabled={busy} onClick={() => { setErr(null); setStep(1); }}>{t('رجوع')}</button>
      </div>
    </form>
  );

  // step 1: the shop and the person
  return (
    <form className="card grid gap-3 reg-shop" onSubmit={next} style={{ maxWidth: 640 }}>
      {progress}
      <h1 className="h3">{t('افتح محلك على احلقلي')}</h1>
      <p className="muted small">{t('3 خطوات بس. الصور والخدمات والمواعيد تكمّلها بعدين من لوحة المحل.')}</p>
      <label className="field">{t('اسم المحل')}<input className="input" required maxLength={80} value={f.shop} onChange={set('shop')} /></label>
      <label className="field">{t('اسم الحلاق')}<input className="input" autoComplete="name" required maxLength={60} value={f.name} onChange={set('name')} /></label>
      <label className="field">{t('رقم التواصل')}<input className="input num" dir="ltr" type="tel" autoComplete="tel" required value={f.phone} onChange={set('phone')} /></label>
      {err && <p className="err" role="alert">{t(err)}</p>}
      <button className="btn lg">{t('التالي')}</button>
    </form>
  );
}

/** The four questions of the 2.0 plan, each pointing at one plan (the plan key never changes). */

/**
 * «اختيار الباقة بالسؤال» (Ehlaqly 2.0): the barber answers what they need and sees the plan that fits,
 * with its price and limits from the `plans` table. System is bought, never on the free trial.
 */
function PlanByQuestion({ busy, chosen, onChoose, onLater }: { busy: boolean; chosen: PlanKey | null; onChoose: (k: PlanKey) => void; onLater: () => void }) {
  const t = useT();
  const loaded = usePublicPlans();
  const native = useNative();
  const ios = useIosApp();
  const [pick, setPick] = useState<PlanKey | null>(null);
  const [all, setAll] = useState(false);
  const p = loaded.plans?.find((x) => x.key === pick) ?? null;
  const trial = p ? p.public_offer !== false : false;
  return (
    <div className="grid gap-3">
      <p className="muted small" style={{ margin: 0 }}>{t('إيه اللي محتاجه أكتر؟')}</p>
      <div className="plan-q" role="radiogroup" aria-label={t('إيه اللي محتاجه أكتر؟')}>
        {PLAN_QUESTIONS.map((x) => (
          <button type="button" key={x.k} role="radio" aria-checked={pick === x.k} className={`plan-q-opt${pick === x.k ? ' on' : ''}`} onClick={() => { setPick(x.k); setAll(false); }}>
            <b>{t(x.q)}</b><span className="muted small">{t(x.s)}</span>
          </button>
        ))}
      </div>
      {pick && !loaded.plans && <div className="empty small" aria-busy={!loaded.failed}>{loaded.failed ? t('مقدرناش نجيب الباقات. جرّب تاني.') : t('بنجيب الباقات...')}</div>}
      {p && (
        <div className="card grid gap-2 plan-fit">
          <span className="small muted">{t('الباقة المناسبة ليك')}</span>
          <b className="row" style={{ gap: 6 }}>{p.icon && <Icon name={p.icon} size={18} />}{t(p.name)}</b>
          {ios === false && !native && <span className="tier-price num">{p.month.list_egp ? <><s className="muted small">{formatPlanEgp(p.month.list_egp)}</s> </> : null}{formatPlanEgp(p.month.egp)} <span className="muted small">{t('في الشهر')}</span></span>}
          {trial && ios === false && !native && launchOffer(p) && <span className="pill ok" style={{ justifySelf: 'start' }}>{launchOffer(p)}</span>}
          <span className="small">{ticketsText(p)}</span>
          {staffText(p) && <span className="small">{staffText(p)}</span>}
          {trial
            ? <button type="button" className="btn lg" disabled={busy} onClick={() => onChoose(p.key)}>{t(busy && chosen === p.key ? 'لحظة...' : 'ابدأ بالباقة دي')}</button>
            : <p className="note small" style={{ margin: 0 }}><Icon name="info" size={18} /><span>{t('الباقة دي مش ضمن الفترة المجانية. تقدر تشتركها من «الاشتراك» في لوحة المحل.')}</span></p>}
        </div>
      )}
      <button type="button" className="link-btn small" aria-expanded={all} onClick={() => setAll(!all)}>{t('شوف كل الباقات')}</button>
      {all && <TierPick value={chosen ?? pick ?? 'start'} onPick={onChoose} loaded={loaded} />}
      <button type="button" className="btn ghost" disabled={busy} onClick={onLater}>{t('بعدين')}</button>
    </div>
  );
}

/** No shop yet: register your own shop, or join a shop you work at with its code. */
export function JoinOrRegister({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<'own' | 'join'>('own');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<JoinResult | null>(null);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const previous = useRef<JoinRequest[] | null>(null);
  const load = useCallback(async () => {
    const list = await call<JoinRequest[]>('my_shop_join_requests');
    if (previous.current === null && list.some((r) => r.status === 'pending')) setMode('join');
    if (list.some((r) => r.status === 'accepted' && previous.current?.some((old) => old.id === r.id && old.status === 'pending'))) onDone();
    previous.current = list;
    setRequests(list);
  }, [onDone]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void load().catch(() => setErr('ماقدرناش نحمّل طلبات الانضمام. اتأكد من النت.')); };
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [load]);
  const join = async () => {
    setErr(null); setResult(null); setBusy(true);
    try {
      const me = await myProfile();
      if (!me?.phone) throw new Error('كمّل بيانات حسابك (الاسم والرقم) الأول.');
      const reply = await call<{ status: JoinResult }>('request_shop_join', { p_name: me.full_name, p_phone: me.phone, p_code: code });
      setResult(reply.status);
      if (reply.status === 'member') onDone();
      if (reply.status === 'pending') { setCode(''); await load(); }
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="grid gap-3">
      <div className="seg two">
        <button className={`seg-btn${mode === 'own' ? ' on' : ''}`} onClick={() => setMode('own')}><Icon name="store" size={26} />{t('عندي محل')}</button>
        <button className={`seg-btn${mode === 'join' ? ' on' : ''}`} onClick={() => setMode('join')}><Icon name="users" size={26} />{t('بشتغل في محل')}</button>
      </div>
      {mode === 'own' ? <RegisterShop onDone={onDone} /> : (
        <div className="card grid gap-3" style={{ maxWidth: 480 }}>
          <h1 className="h3">{t('انضم لمحل بكود')}</h1>
          <span className="muted small">{t('اطلب الكود من صاحب المحل. هتدخل الفريق بعد موافقته.')}</span>
          <input className="input num" dir="ltr" aria-label={t('كود الانضمام')} placeholder={t('كود الانضمام')} value={code} onChange={(e) => setCode(staffInviteInput(e.target.value))} />
          {err && <p className="err" role="alert">{t(err)}</p>}
          {result && <p className="note" role="status">{t(JOIN_RESULT[result])}</p>}
          <button className="btn lg" disabled={busy || ![10, 12].includes(code.length)} onClick={join}>{t(busy ? 'بنبعت الطلب...' : 'ابعت طلب انضمام')}</button>
          {requests.length > 0 && <ul className="grid gap-2" aria-label={t('طلبات الانضمام')}>
            {requests.map((r) => <li key={r.id} className="between"><b>{r.shop}</b><span className="small">{t(JOIN_STATUS[r.status])}</span></li>)}
          </ul>}
        </div>
      )}
    </div>
  );
}
