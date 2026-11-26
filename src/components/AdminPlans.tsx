'use client';
import { onlyDigits } from '@/lib/format';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, sbAvailable, whoami } from '@/lib/sb';

type Plan = { key: string; name: string; tier: number; egp_month: number; egp_per_usd: number; monthly_tickets: number | null; discount_pct: number };
type Draft = { egp: string; tickets: string; discount: string };

const draftOf = (p: Plan): Draft => ({ egp: String(p.egp_month), tickets: p.monthly_tickets == null ? '' : String(p.monthly_tickets), discount: String(p.discount_pct) });
const digits = (v: string, max: number) => onlyDigits(v).slice(0, max);

/**
 * Admin, real database: each plan's monthly price, monthly customer limit and first-paid-month discount
 * (admin_plans / admin_set_plan). The database checks every value; new quotes follow at once,
 * public screens within 5 minutes, and existing invoices keep their amount.
 */
export default function AdminPlans() {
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
      await call('admin_set_plan', {
        p_plan: p.key, p_egp_month: Number(d.egp), p_monthly_tickets: d.tickets === '' ? null : Number(d.tickets), p_discount_pct: Number(d.discount || 0),
      });
      setMsg(`اتحفظت باقة «${p.name}». الشاشات هتتحدث في خلال ٥ دقايق.`);
      await load();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  };

  return (
    <div className="card grid gap-3">
      <h2 className="h4"><Icon name="sliders" size={20} /> أسعار الباقات</h2>
      <p className="muted small">السعر بالجنيه في الشهر (السنة = ١٠ شهور). الفواتير القديمة بتفضل بسعرها.</p>
      {msg && <p className="note" role="status"><span>{msg}</span></p>}
      {plans.map((p) => {
        const d = draft[p.key] ?? draftOf(p);
        const set = (k: keyof Draft, v: string) => setDraft((x) => ({ ...x, [p.key]: { ...d, [k]: v } }));
        const changed = JSON.stringify(d) !== JSON.stringify(draftOf(p));
        return (
          <section key={p.key} className="card grid gap-2">
            <div className="between"><b>{p.name}</b><span className="muted small">فئة {p.tier}</span></div>
            <label className="field"><span className="small muted">السعر في الشهر (جنيه، مضاعفات {p.egp_per_usd})</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={d.egp} onChange={(e) => set('egp', digits(e.target.value, 6))} /></label>
            <label className="field"><span className="small muted">عدد العملاء في الشهر (فاضي = من غير حد)</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={d.tickets} onChange={(e) => set('tickets', digits(e.target.value, 7))} /></label>
            <label className="field"><span className="small muted">خصم أول شهر مدفوع (٪)</span>
              <input className="input num" dir="ltr" inputMode="numeric" value={d.discount} onChange={(e) => set('discount', digits(e.target.value, 2))} /></label>
            <button className="btn sm" disabled={!changed || busy === p.key} onClick={() => save(p)}>{busy === p.key ? '...' : 'احفظ الباقة'}</button>
          </section>
        );
      })}
    </div>
  );
}
