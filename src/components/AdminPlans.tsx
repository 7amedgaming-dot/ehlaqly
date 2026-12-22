'use client';
import type React from 'react';
import { useT } from '@/lib/prefs-context';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, sbAvailable, whoami } from '@/lib/sb';
import { onlyDigits } from '@/lib/format';
import { uiLocale } from '@/lib/i18n';

type Plan = { key: string; name: string; tier: number; egp_month: number; egp_per_usd: number; monthly_tickets: number | null; discount_pct: number;
  max_staff: number | null; max_chairs: number | null; features: string[]; color: string | null;
  description?: string | null; signup_hidden?: boolean; public_offer?: boolean };
type Draft = { egp: string; tickets: string; discount: string; staff: string; chairs: string; features: string[]; color: string;
  name: string; description: string; hidden: boolean };

/** What a plan can open (plans.features, R5.8): every desk and server check follows this list. */
const FEATURES: { k: string; label: string }[] = [
  { k: 'requests', label: 'طلبات الحجز من المنصة' }, { k: 'auto_accept', label: 'القبول التلقائي' }, { k: 'stats', label: 'أرقام اليوم والشهر' },
  { k: 'pos', label: 'الكاشير والفواتير' }, { k: 'queue', label: 'الدور والكراسي' }, { k: 'accounts', label: 'الحسابات والخزنة' },
  { k: 'reports', label: 'التقارير' }, { k: 'money', label: 'المصاريف والفواتير اليدوية' }, { k: 'staff', label: 'العمال' },
  { k: 'stock', label: 'المنتجات والمخزون' }, { k: 'customers', label: 'دفتر الزباين' }, { k: 'custom', label: 'تخصيص المحل' },
  { k: 'branches', label: 'الفروع' },
];

const opt = (n: number | null) => (n == null ? '' : String(n));
const draftOf = (p: Plan): Draft => ({ egp: String(p.egp_month), tickets: opt(p.monthly_tickets), discount: String(p.discount_pct), staff: opt(p.max_staff), chairs: opt(p.max_chairs),
  features: [...(p.features ?? [])].sort(), color: p.color ?? '#0B5BD3',
  name: p.name, description: p.description ?? '', hidden: !!p.signup_hidden });
const num = (v: string) => (v === '' ? null : Number(v));
const digits = (v: string, max: number) => onlyDigits(v, max);

/**
 * Admin, real database: each plan's monthly price, monthly customer limit, first-paid-month discount
 * (admin_plans / admin_set_plan) and its worker and chair limits (admin_set_plan_limits, master plan R5.10). The database checks every value; new quotes follow at once,
 * public screens within 5 minutes, and existing invoices keep their amount.
 */
export default function AdminPlans() {
  const t = useT();
  const [ok, setOk] = useState<boolean | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const me = await whoami();
      if (!me?.is_admin) { setOk(false); return; }
      setOk(true);
      const list = await call<Plan[]>('admin_plans');
      setPlans(list);
      setDraft(Object.fromEntries(list.map((p) => [p.key, draftOf(p)])));
    } catch (e) { setMsg((e as Error).message); }
  }, []);
  useEffect(() => { if (sbAvailable) void load(); }, [load]);
  if (!sbAvailable || ok !== true) return null;

  const save = async (p: Plan) => {
    const d = draft[p.key];
    setBusy(p.key); setMsg(null);
    try {
      const o = draftOf(p);
      if (d.egp !== o.egp || d.tickets !== o.tickets || d.discount !== o.discount) {
        await call('admin_set_plan', { p_plan: p.key, p_egp_month: Number(d.egp), p_monthly_tickets: num(d.tickets), p_discount_pct: Number(d.discount || 0) });
      }
      if (d.staff !== o.staff || d.chairs !== o.chairs) {
        await call('admin_set_plan_limits', { p_plan: p.key, p_max_staff: num(d.staff), p_max_chairs: num(d.chairs) });
      }
      if (d.name !== o.name || d.description !== o.description || d.hidden !== o.hidden) {
        await call('admin_set_plan_details', { p_plan: p.key, p_name: d.name.trim(), p_description: d.description.trim() || null, p_signup_hidden: d.hidden });
      }
      if (JSON.stringify(d.features) !== JSON.stringify(o.features) || d.color !== o.color) {
        await call('admin_set_plan_features', { p_plan: p.key, p_features: d.features, p_color: d.color });
      }
      setMsg(t('اتحفظت باقة «{name}». الشاشات هتتحدث في خلال ٥ دقايق.', { name: p.name }));
      await load();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  };

  const move = async (i: number, by: -1 | 1) => {
    const keys = plans.map((p) => p.key);
    [keys[i], keys[i + by]] = [keys[i + by], keys[i]];
    setBusy('order'); setMsg(null);
    try { await call('admin_set_plan_order', { p_keys: keys }); await load(); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  };

  return (
    <div className="card grid gap-3">
      <h2 className="h4"><Icon name="sliders" size={20} /> {t('أسعار وحدود الباقات')}</h2>
      <p className="muted small">{t('السعر بالجنيه في الشهر (السنة = ١٠ شهور). الفواتير القديمة بتفضل بسعرها.')}</p>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      <V2Prices />
      {/* Every shop is on V2: these old plans rows set no price or limit a shop pays or gets. Folded so nobody takes
          them for the live prices; still here for «hide from sign-up» and the order. */}
      <details className="card grid gap-2">
        <summary><b>{t('الباقات القديمة (مش مستخدمة)')}</b></summary>
        <p className="note warn">{t('كل المحلات على باقات V2. الأسعار والحدود هنا مش بتأثر على أي محل؛ عدّل من «أسعار باقات V2» فوق. «اخفيها من التسجيل» بس لسه بيخفي الباقة من شاشة التسجيل.')}</p>
      {plans.map((p, i) => {
        const d = draft[p.key] ?? draftOf(p);
        const set = (k: keyof Draft, v: string | string[] | boolean) => setDraft((x) => ({ ...x, [p.key]: { ...d, [k]: v } }));
        const toggle = (f: string) => set('features', (d.features.includes(f) ? d.features.filter((x) => x !== f) : [...d.features, f]).sort());
        const changed = JSON.stringify(d) !== JSON.stringify(draftOf(p));
        return (
          <section key={p.key} className="card grid gap-2">
            <div className="between" style={{ '--plan': d.color } as React.CSSProperties}><b className="row"><span className="plan-dot" aria-hidden />{t(p.name)}
              {p.signup_hidden && <span className="pill warn">{t('مخفية من التسجيل')}</span>}</b>
              <span className="row"><span className="muted small">{t('فئة')} {p.tier}</span>
                <button type="button" className="btn sm ghost" disabled={!!busy || i === 0} onClick={() => move(i, -1)} aria-label={t('طلّع «{name}» لفوق', { name: p.name })}><Icon name="chevronUp" size={16} /></button>
                <button type="button" className="btn sm ghost" disabled={!!busy || i === plans.length - 1} onClick={() => move(i, 1)} aria-label={t('نزّل «{name}» لتحت', { name: p.name })}><Icon name="chevronDown" size={16} /></button></span></div>
            <label className="field"><span className="small muted">{t('اسم الباقة')}</span>
              <input className="input" maxLength={30} value={d.name} onChange={(e) => set('name', e.target.value)} /></label>
            <label className="field"><span className="small muted">{t('وصف الباقة في التسجيل (فاضي = الوصف العادي)')}</span>
              <textarea className="input" rows={2} maxLength={300} value={d.description} onChange={(e) => set('description', e.target.value)} /></label>
            {p.public_offer !== false && <label className="row small"><input type="checkbox" checked={d.hidden} onChange={(e) => set('hidden', e.target.checked)} />
              {t('اخفيها من التسجيل (المحلات اللي عليها بتفضل عليها بنفس شروطها)')}</label>}
            <label className="field"><span className="small muted">{t('السعر في الشهر (جنيه، مضاعفات')} {p.egp_per_usd})</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={d.egp} onChange={(e) => set('egp', digits(e.target.value, 6))} /></label>
            <label className="field"><span className="small muted">{t('عدد العملاء في الشهر (فاضي = من غير حد)')}</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={d.tickets} onChange={(e) => set('tickets', digits(e.target.value, 7))} /></label>
            <label className="field"><span className="small muted">{t('خصم أول شهر مدفوع (٪)')}</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={d.discount} onChange={(e) => set('discount', digits(e.target.value, 2))} /></label>
            <div className="row wrap">
              <label className="field"><span className="small muted">{t('أقصى عدد عمال (فاضي = من غير حد)')}</span>
                <input className="input num" dir="ltr" inputMode="numeric" value={d.staff} onChange={(e) => set('staff', digits(e.target.value, 5))} /></label>
              <label className="field"><span className="small muted">{t('أقصى عدد كراسي (فاضي = من غير حد)')}</span>
                <input className="input num" dir="ltr" inputMode="numeric" value={d.chairs} onChange={(e) => set('chairs', digits(e.target.value, 5))} /></label>
            </div>
            <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="small muted">{t('الباقة دي بتفتح')}</legend>
              <div className="chips">{FEATURES.map((f) => (
                <button key={f.k} type="button" className={`chip${d.features.includes(f.k) ? ' on' : ''}`} aria-pressed={d.features.includes(f.k)} onClick={() => toggle(f.k)}>{t(f.label)}</button>
              ))}</div>
            </fieldset>
            <label className="field"><span className="small muted">{t('لون الباقة')}</span>
              <input className="input" type="color" value={d.color} onChange={(e) => set('color', e.target.value.toUpperCase())} style={{ maxWidth: 120, padding: 4 }} /></label>
            <button className="btn sm" disabled={!changed || busy === p.key} onClick={() => save(p)}>{busy === p.key ? '...' : t('احفظ الباقة')}</button>
          </section>
        );
      })}
      </details>
      <PlanChanges key={plans.map((p) => p.name).join()} names={Object.fromEntries(plans.map((p) => [p.key, p.name]))} />
      <LaunchOffer />
    </div>
  );
}

type V2 = { enroll_new_shops: boolean; enrolled_shops: number;
  offers: { key: string; revision: number; name: string; egp_month: number; branch_egp: number | null; monthly_tickets: number | null;
    max_staff: number | null; max_chairs: number | null; included_shops: number; shops: number }[];
  addons: { quantity: number; egp: number }[] };

/** Subscription V2 (new shops only): each plan's monthly price and the booking add-on prices. A new price is a new version; paid invoices keep theirs. */
function V2Prices() {
  const t = useT();
  const [v, setV] = useState<V2 | null>(null);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setV(await call<V2>('admin_v2_offers')); setEdit({}); } catch (e) { setMsg((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!v?.offers) return msg ? <p className="note" role="status">{msg}</p> : null;
  const save = async (id: string, calls: [('admin_v2_set_offer_price' | 'admin_v2_set_offer_limits' | 'admin_v2_set_addon_price'), Record<string, unknown>][]) => {
    setBusy(id); setMsg(null);
    try {
      for (const [fn, args] of calls) await call(fn, args);
      setMsg(t('اتحفظ. بيسري على الطلبات الجديدة والمحلات اللي لسه في الفترة المجانية؛ اللي دفع بيفضل على شروطه لحد الدفعة الجاية.'));
      await load();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  };
  return (
    <section className="card grid gap-2" aria-label={t('أسعار باقات V2 (المحلات الجديدة)')}>
      <b>{t('أسعار باقات V2 (المحلات الجديدة)')}</b>
      <p className="small muted">{t('المحلات الجديدة بس. تغيير السعر بيعمل نسخة جديدة من الباقة: الفواتير والفترات المدفوعة بتفضل بسعرها، والطلبات الجديدة بالسعر الجديد.')}</p>
      <p className="small">{t(v.enroll_new_shops ? 'تسجيل المحلات الجديدة على V2: شغال' : 'تسجيل المحلات الجديدة على V2: مقفول')} · {t('محلات على V2: {n}', { n: v.enrolled_shops })}</p>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      {v.offers.map((o) => {
        const was = { egp: String(o.egp_month), tickets: opt(o.monthly_tickets), staff: opt(o.max_staff), chairs: opt(o.max_chairs) };
        const d = { egp: edit[o.key + ':egp'] ?? was.egp, tickets: edit[o.key + ':tickets'] ?? was.tickets,
          staff: edit[o.key + ':staff'] ?? was.staff, chairs: edit[o.key + ':chairs'] ?? was.chairs };
        const field = (k: keyof typeof d, label: string, max: number) => (
          <label className="field"><span className="small muted">{label}</span>
            <input className="input num" dir="ltr" inputMode="numeric" value={d[k]} onChange={(e) => setEdit((x) => ({ ...x, [o.key + ':' + k]: digits(e.target.value, max) }))} style={{ maxWidth: 120 }} /></label>);
        const limitsChanged = d.tickets !== was.tickets || d.staff !== was.staff || d.chairs !== was.chairs;
        const calls: Parameters<typeof save>[1] = [];
        if (d.egp !== was.egp) calls.push(['admin_v2_set_offer_price', { p_plan: o.key, p_egp_month: Number(d.egp) }]);
        if (limitsChanged) calls.push(['admin_v2_set_offer_limits', { p_plan: o.key, p_monthly_tickets: num(d.tickets), p_max_staff: num(d.staff), p_max_chairs: num(d.chairs) }]);
        return (
          <div key={o.key} className="grid gap-1" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
            <b>{t(o.name)}</b>
            <span className="small muted">{t('نسخة')} {o.revision} · {t('محلات عليها')}: {o.shops}
              {o.included_shops > 1 && <> · {t('محلات داخلة')}: {o.included_shops}</>}{o.branch_egp != null && <> · {t('فرع زيادة')}: {o.branch_egp.toLocaleString(uiLocale())} {t('ج')}</>}</span>
            <div className="row wrap">
              {field('egp', t('السعر في الشهر (جنيه، مضاعفات') + ' 50)', 6)}
              {field('tickets', t('عدد العملاء في الشهر (فاضي = من غير حد)'), 7)}
              {field('staff', t('أقصى عدد عمال (فاضي = من غير حد)'), 5)}
              {field('chairs', t('أقصى عدد كراسي (فاضي = من غير حد)'), 5)}
            </div>
            <button className="btn sm" disabled={busy === o.key || !calls.length || !d.egp} onClick={() => save(o.key, calls)}>{busy === o.key ? '...' : t('حفظ')}</button>
          </div>
        );
      })}
      <b>{t('أسعار الحجوزات الإضافية')}</b>
      {v.addons.map((a) => {
        const id = 'addon:' + a.quantity;
        const val = edit[id] ?? String(a.egp);
        return (
          <div key={id} className="row wrap">
            <span className="small">{t('{n} حجز', { n: a.quantity })}</span>
            <input className="input num" dir="ltr" inputMode="numeric" aria-label={t('السعر')} value={val} onChange={(e) => setEdit((x) => ({ ...x, [id]: digits(e.target.value, 6) }))} style={{ maxWidth: 120 }} />
            <button className="btn sm ghost" disabled={busy === id || val === String(a.egp) || !val}
              onClick={() => save(id, [['admin_v2_set_addon_price', { p_quantity: a.quantity, p_egp: Number(val) }]])}>{busy === id ? '...' : t('حفظ')}</button>
          </div>
        );
      })}
    </section>
  );
}

/** R19.8 the launch offer dates: shops registered before «launch_on» are free until «free_until»; from that day 7 free days, then the first-month discount. */
function LaunchOffer() {
  const t = useT();
  const [v, setV] = useState<{ free_until: string; launch_on: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void call<{ free_until: string; launch_on: string }>('admin_launch_offer').then(setV).catch(() => setV(null)); }, []);
  if (!v) return null;
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const n = await call<number>('admin_set_launch_offer', { p_free_until: v.free_until, p_launch_on: v.launch_on });
      setMsg(t('اتحفظ. اتمدّت الفترة المجانية لـ {n} محل.', { n }));
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-2">
      <b>{t('عرض الإطلاق والعرض الجديد')}</b>
      <p className="small muted">{t('المحلات اللي تتسجل قبل «بداية العرض الجديد» مجانًا لحد التاريخ ده. من اليوم ده: ٧ أيام مجانًا، وأول شهر مدفوع بخصم أول شهر بتاع الباقة. سيستم فقط: ٧ أيام مجانًا من غير عرض ولا خصم. التواريخ بتطوّل الفترة المجانية بس، عمرها ما تقصّرها.')}</p>
      <div className="row wrap">
        <label className="field"><span className="small muted">{t('مجاني لحد')}</span>
          <input className="input" type="date" value={v.free_until} onChange={(e) => setV({ ...v, free_until: e.target.value })} /></label>
        <label className="field"><span className="small muted">{t('بداية العرض الجديد')}</span>
          <input className="input" type="date" value={v.launch_on} onChange={(e) => setV({ ...v, launch_on: e.target.value })} /></label>
      </div>
      <button className="btn sm" disabled={busy} onClick={save}>{busy ? '...' : t('احفظ التواريخ')}</button>
      {msg && <p className="note">{msg}</p>}
    </section>
  );
}

/** Admin 2.0 §11: every change to a plan's price, limits, name or visibility, from the audit log. */
function PlanChanges({ names }: { names: Record<string, string> }) {
  const t = useT();
  const [list, setList] = useState<{ at: string; plan: string; by_name: string | null; changes: Record<string, [unknown, unknown]> }[] | null>(null);
  useEffect(() => { void call<typeof list>('admin_plan_changes', { p_limit: 30 }).then(setList).catch(() => setList([])); }, []);
  if (!list?.length) return null;
  const FIELD: Record<string, string> = { name: 'الاسم', egp: 'السعر في الشهر', monthly_tickets: 'العملاء في الشهر', discount_pct: 'خصم أول شهر', max_staff: 'العمال',
    max_chairs: 'الكراسي', features: 'المميزات', signup_hidden: 'مخفية من التسجيل', description: 'الوصف', active: 'شغالة' };
  const show = (k: string, v: unknown) => v == null ? '—' : k === 'egp' ? `${Number(v).toLocaleString(uiLocale())} ${t('ج')}` : Array.isArray(v) ? String(v.length) : typeof v === 'boolean' ? t(v ? 'أيوه' : 'لأ') : String(v);
  return (
    <details className="card">
      <summary className="row"><Icon name="clock" size={18} /><b>{t('سجل تغييرات الباقات')}</b></summary>
      <ul className="grid gap-2" style={{ marginTop: 10 }}>
        {list.map((c, i) => (
          <li key={i} className="small">
            <b>{t(names[c.plan] ?? c.plan)}</b> · {new Date(c.at).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}
            {c.by_name && <span className="muted"> · {c.by_name}</span>}
            <div className="muted">{Object.entries(c.changes).map(([k, [a, b]]) => `${t(FIELD[k] ?? k)}: ${show(k, a)} ← ${show(k, b)}`).join(' · ')}</div>
          </li>
        ))}
      </ul>
    </details>
  );
}
