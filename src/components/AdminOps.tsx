'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call, callOr } from '@/lib/sb';
import type { PublicPlan } from '@/lib/plans';

/* A3.10 part 2: plan states, urgent tasks and push health (admin_ops_summary). Real rows only;
   says so when they can't be read, so it never shows made-up zeros. The rest of the home page (children) sits between
   today's decisions and the plan and health tables. */
export type AdminOpsSummary = {
  by_plan: { plan: string; name: string; tier: number | null; trial: number; active: number; grace: number; ended: number; total: number }[];
  tasks: { shops_pending: number; shops_held: number; payments_waiting: number; support_open: number; support_unanswered: number; location_review: number; shops_grace: number };
  health: { push_backlog: number; push_failed_24h: number; push_sent_24h: number; checked_at: string };
};

type AlertKey = 'shops_pending' | 'payments_waiting' | 'support_unanswered' | 'location_review' | 'shops_grace' | 'push_backlog';
/** V4 3.9: from which count each number alerts; 0 = never. */
type Alerts = { min: Record<AlertKey, number>; can_edit: boolean };

const n = (x: number) => x.toLocaleString(uiLocale());

export default function AdminOps({ children }: { children?: ReactNode }) {
  const t = useT();
  const [s, setS] = useState<AdminOpsSummary | null | undefined>(undefined);
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [catalog, setCatalog] = useState<PublicPlan[]>([]);
  useEffect(() => {
    let active = true;
    void callOr<AdminOpsSummary | null>('admin_ops_summary', {}, async () => null)
      .then((x) => { if (active) setS(x?.tasks && x.health && Array.isArray(x.by_plan) ? x : null); })
      .catch(() => { if (active) setS(null); });
    void callOr<Alerts | null>('admin_ops_alerts', {}, async () => null)
      .then((x) => { if (active && x?.min) setAlerts(x); })
      .catch(() => { /* every number above 0 alerts */ });
    void callOr<PublicPlan[]>('plans_public', {}, async () => [])
      .then((x) => { if (active && Array.isArray(x)) setCatalog(x); })
      .catch(() => { /* the table still lists the plans that have shops */ });
    return () => { active = false; };
  }, []);
  if (!s) return (
    <>
      <section className="card grid gap-2" aria-label={t('قرارات النهارده')}>
        <b>{t('قرارات النهارده')}</b>
        <p className="muted small" role="status">{s === null ? t('الأرقام مش متاحة دلوقتي.') : t('بنحسب الأرقام...')}</p>
      </section>
      {children}
    </>
  );
  const on = (key: AlertKey, count: number) => { const min = alerts?.min[key] ?? 1; return min > 0 && count >= min; };
  const tasks: { key: Exclude<AlertKey, 'push_backlog'>; label: string; href: string; icon: 'clock' | 'wallet' | 'chat' | 'pin' | 'alert' }[] = [
    { key: 'shops_pending', label: t('محل مستني المراجعة'), href: '#shops?view=pending', icon: 'clock' },
    { key: 'payments_waiting', label: t('دفعة مستنية تأكيد'), href: '#payments?view=waiting', icon: 'wallet' },
    { key: 'support_unanswered', label: t('طلب دعم من غير رد'), href: '#help', icon: 'chat' },
    { key: 'location_review', label: t('مكان محل محتاج مراجعة'), href: '#map', icon: 'pin' },
    { key: 'shops_grace', label: t('محل في فترة السماح'), href: '#shops', icon: 'alert' },
  ];
  const active = tasks.filter((x) => on(x.key, s.tasks[x.key]));   // what alerts comes first
  const sorted = [...active, ...tasks.filter((x) => !active.includes(x))];
  // The summary counts shops only, so a plan on sale with no shop is missing from it: a true zero, added here.
  const byPlan = [...s.by_plan, ...catalog.filter((p) => !s.by_plan.some((x) => x.plan === p.key))
    .map((p) => ({ plan: p.key, name: p.name, tier: p.tier, trial: 0, active: 0, grace: 0, ended: 0, total: 0 }))];
  const pushWarn = s.health.push_failed_24h > s.health.push_sent_24h;
  return (
    <>
      <section className="card grid gap-2" aria-label={t('قرارات النهارده')}>
        <b>{t('قرارات النهارده')}</b>
        {!active.length && <p className="muted small">{t('مفيش حاجة وصلت لحد التنبيه دلوقتي.')}</p>}
        <div className="kpi-grid">
          {sorted.map((x) => (
            <a key={x.key} href={x.href} className={`kpi${active.includes(x) ? ' warn' : ''}`} data-task={x.key}>
              <Icon name={x.icon} size={22} /><b className="num">{n(s.tasks[x.key])}</b><span>{x.label}</span>
            </a>
          ))}
        </div>
        <small className="muted">{t('طلبات الدعم المفتوحة: {value}', { value: n(s.tasks.support_open) })} · {t('محلات متوقفة أو مرفوضة: {value}', { value: n(s.tasks.shops_held) })}</small>
        {alerts?.can_edit && <AlertSettings alerts={alerts} onSaved={(min) => setAlerts({ ...alerts, min })}
          rows={[...tasks.map((x) => [x.key, x.label] as const), ['push_backlog', t('إشعار متأخر أكتر من 5 دقايق')]]} />}
      </section>
      {children}
      {byPlan.length > 0 && (
        <section className="card grid gap-2" aria-label={t('المحلات حسب الباقة')}>
          <b>{t('المحلات حسب الباقة')}</b>
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead><tr><th>{t('الباقة')}</th><th>{t('تجربة')}</th><th>{t('شغال')}</th><th>{t('سماح')}</th><th>{t('منتهي')}</th><th>{t('الكل')}</th></tr></thead>
              <tbody>
                {byPlan.map((p) => (
                  <tr key={p.plan} data-plan={p.plan}>
                    <td>{p.plan === 'none' ? t('من غير باقة') : p.name}</td>
                    <td className="num">{n(p.trial)}</td><td className="num">{n(p.active)}</td>
                    <td className="num">{n(p.grace)}</td><td className="num">{n(p.ended)}</td><td className="num"><b>{n(p.total)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="card grid gap-2" aria-label={t('صحة النظام')}>
        <b>{t('صحة النظام')}</b>
        <div className="kpi-grid">
          <div className={`kpi${on('push_backlog', s.health.push_backlog) ? ' warn' : ''}`}><Icon name="bell" size={22} /><b className="num">{n(s.health.push_backlog)}</b><span>{t('إشعار متأخر أكتر من 5 دقايق')}</span></div>
          <div className="kpi"><Icon name="check" size={22} /><b className="num">{n(s.health.push_sent_24h)}</b><span>{t('إشعار اتبعت آخر 24 ساعة')}</span></div>
          <div className={`kpi${pushWarn ? ' warn' : ''}`}><Icon name="alert" size={22} /><b className="num">{n(s.health.push_failed_24h)}</b><span>{t('إشعار فشل آخر 24 ساعة')}</span></div>
        </div>
      </section>
    </>
  );
}

function AlertSettings({ alerts, rows, onSaved }: { alerts: Alerts; rows: (readonly [AlertKey, string])[]; onSaved: (min: Alerts['min']) => void }) {
  const t = useT();
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(rows.map(([k]) => [k, String(alerts.min[k])])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (Object.values(form).some((v) => !/^\d{1,3}$/.test(v))) return setMsg({ ok: false, t: t('حد التنبيه لازم يكون رقم من 0 لـ 999.') });
    const min = Object.fromEntries(rows.map(([k]) => [k, Number(form[k])])) as Alerts['min'];
    setBusy(true);
    try { await call('admin_ops_alerts_save', { p_min: min }); onSaved(min); setMsg({ ok: true, t: t('اتحفظ.') }); }
    catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
    setBusy(false);
  };
  return (
    <details>
      <summary className="row" style={{ cursor: 'pointer', minHeight: 44 }}><Icon name="sliders" size={18} /><b>{t('ظبّط التنبيهات')}</b></summary>
      <form className="grid gap-2" onSubmit={save} noValidate>
        <p className="small muted">{t('الرقم اللي يبدأ التنبيه من عنده. 0 يعني من غير تنبيه.')}</p>
        {rows.map(([k, label]) => <label key={k} className="between small"><span>{label}</span>
          <input className="input sm" style={{ width: 80 }} type="number" inputMode="numeric" min={0} max={999} value={form[k]}
            onChange={(e) => { setForm({ ...form, [k]: e.target.value }); setMsg(null); }} /></label>)}
        <button className="btn sm" disabled={busy}>{t('احفظ')}</button>
        {msg && <p className={msg.ok ? 'note' : 'err'} role={msg.ok ? 'status' : 'alert'}><span>{msg.t}</span></p>}
      </form>
    </details>
  );
}
