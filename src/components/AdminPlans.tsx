'use client';
import type React from 'react';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, sbAvailable, whoami } from '@/lib/sb';
import { onlyDigits } from '@/lib/format';

type Plan = { key: string; name: string; tier: number; egp_month: number; egp_per_usd: number; monthly_tickets: number | null; discount_pct: number;
  max_staff: number | null; max_chairs: number | null; features: string[]; color: string | null };
type Draft = { egp: string; tickets: string; discount: string; staff: string; chairs: string; features: string[]; color: string };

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
  features: [...(p.features ?? [])].sort(), color: p.color ?? '#0B5BD3' });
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
      if (JSON.stringify(d.features) !== JSON.stringify(o.features) || d.color !== o.color) {
        await call('admin_set_plan_features', { p_plan: p.key, p_features: d.features, p_color: d.color });
      }
      setMsg(t('اتحفظت باقة «{name}». الشاشات هتتحدث في خلال ٥ دقايق.', { name: p.name }));
      await load();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  };

  return (
    <div className="card grid gap-3">
      <h2 className="h4"><Icon name="sliders" size={20} /> {t('أسعار وحدود الباقات')}</h2>
      <p className="muted small">{t('السعر بالجنيه في الشهر (السنة = ١٠ شهور). الفواتير القديمة بتفضل بسعرها.')}</p>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      {plans.map((p) => {
        const d = draft[p.key] ?? draftOf(p);
        const set = (k: keyof Draft, v: string | string[]) => setDraft((x) => ({ ...x, [p.key]: { ...d, [k]: v } }));
        const toggle = (f: string) => set('features', (d.features.includes(f) ? d.features.filter((x) => x !== f) : [...d.features, f]).sort());
        const changed = JSON.stringify(d) !== JSON.stringify(draftOf(p));
        return (
          <section key={p.key} className="card grid gap-2">
            <div className="between" style={{ '--plan': d.color } as React.CSSProperties}><b className="row"><span className="plan-dot" aria-hidden />{t(p.name)}</b><span className="muted small">{t('فئة')} {p.tier}</span></div>
            <label className="field"><span className="small muted">{t('السعر في الشهر (جنيه، مضاعفات')} {p.egp_per_usd})</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={d.egp} onChange={(e) => set('egp', digits(e.target.value, 6))} /></label>
            <label className="field"><span className="small muted">{t('عدد العملاء في الشهر (فاضي = من غير حد)')}</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={d.tickets} onChange={(e) => set('tickets', digits(e.target.value, 7))} /></label>
            <label className="field"><span className="small muted">{t('خصم أول شهر مدفوع (٪)')}</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={d.discount} onChange={(e) => set('discount', digits(e.target.value, 2))} /></label>
            <div className="row">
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
      <LaunchOffer />
    </div>
  );
}

/** R19.8 the launch offer dates: pre-launch shops are free until «free_until»; the first paid month is half price. */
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
      setMsg(t('اتحفظ. اتمدّ الشهر المجاني لـ {n} محل.', { n }));
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-2">
      <b>{t('عرض الافتتاح')}</b>
      <p className="small muted">{t('المحلات اللي تتفعل قبل يوم الافتتاح مجانًا لحد التاريخ ده، وأول شهر مدفوع بنص التمن. بعد الافتتاح: أول شهر مجاني وتاني شهر بنص التمن. التواريخ بتطوّل الشهر المجاني بس، عمرها ما تقصّره.')}</p>
      <div className="row">
        <label className="field"><span className="small muted">{t('مجاني لحد')}</span>
          <input className="input" type="date" value={v.free_until} onChange={(e) => setV({ ...v, free_until: e.target.value })} /></label>
        <label className="field"><span className="small muted">{t('يوم الافتتاح')}</span>
          <input className="input" type="date" value={v.launch_on} onChange={(e) => setV({ ...v, launch_on: e.target.value })} /></label>
      </div>
      <button className="btn sm" disabled={busy} onClick={save}>{busy ? '...' : t('احفظ التواريخ')}</button>
      {msg && <p className="note">{msg}</p>}
    </section>
  );
}
