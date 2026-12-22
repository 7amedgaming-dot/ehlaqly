'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { callOr } from '@/lib/sb';
import type { PublicPlan } from '@/lib/plans';

/* A3.10 part 2: plan states, urgent tasks and push health (admin_ops_summary). Real rows only;
   hidden until the migration is live, so it never shows made-up zeros. */
export type AdminOpsSummary = {
  by_plan: { plan: string; name: string; tier: number | null; trial: number; active: number; grace: number; ended: number; total: number }[];
  tasks: { shops_pending: number; shops_held: number; payments_waiting: number; support_open: number; support_unanswered: number; location_review: number; shops_grace: number };
  health: { push_backlog: number; push_failed_24h: number; push_sent_24h: number; checked_at: string };
};

const n = (x: number) => x.toLocaleString(uiLocale());

export default function AdminOps() {
  const t = useT();
  const [s, setS] = useState<AdminOpsSummary | null>(null);
  const [catalog, setCatalog] = useState<PublicPlan[]>([]);
  useEffect(() => {
    let active = true;
    void callOr<AdminOpsSummary | null>('admin_ops_summary', {}, async () => null)
      .then((x) => { if (active) setS(x); })
      .catch(() => { if (active) setS(null); });
    void callOr<PublicPlan[]>('plans_public', {}, async () => [])
      .then((x) => { if (active && Array.isArray(x)) setCatalog(x); })
      .catch(() => { /* the table still lists the plans that have shops */ });
    return () => { active = false; };
  }, []);
  if (!s || !s.tasks || !s.health || !Array.isArray(s.by_plan)) return null;
  const tasks: { key: keyof AdminOpsSummary['tasks']; label: string; href: string; icon: 'clock' | 'wallet' | 'chat' | 'pin' | 'alert' }[] = [
    { key: 'shops_pending', label: t('محل مستني المراجعة'), href: '#shops', icon: 'clock' },
    { key: 'payments_waiting', label: t('دفعة مستنية تأكيد'), href: '#payments', icon: 'wallet' },
    { key: 'support_unanswered', label: t('طلب دعم من غير رد'), href: '#help', icon: 'chat' },
    { key: 'location_review', label: t('مكان محل محتاج مراجعة'), href: '#shops', icon: 'pin' },
    { key: 'shops_grace', label: t('محل في فترة السماح'), href: '#shops', icon: 'alert' },
  ];
  // The summary counts shops only, so a plan on sale with no shop is missing from it: a true zero, added here.
  const byPlan = [...s.by_plan, ...catalog.filter((p) => !s.by_plan.some((x) => x.plan === p.key))
    .map((p) => ({ plan: p.key, name: p.name, tier: p.tier, trial: 0, active: 0, grace: 0, ended: 0, total: 0 }))];
  const pushWarn = s.health.push_backlog > 0 || s.health.push_failed_24h > s.health.push_sent_24h;
  return (
    <section className="grid gap-3" aria-label={t('المهام والباقات')}>
      <section className="card grid gap-2" aria-label={t('مهام عاجلة')}>
        <b>{t('مهام عاجلة')}</b>
        <div className="kpi-grid">
          {tasks.map((x) => (
            <a key={x.key} href={x.href} className={`kpi${s.tasks[x.key] ? ' warn' : ''}`} data-task={x.key}>
              <Icon name={x.icon} size={22} /><b className="num">{n(s.tasks[x.key])}</b><span>{x.label}</span>
            </a>
          ))}
        </div>
        <small className="muted">{t('طلبات الدعم المفتوحة: {value}', { value: n(s.tasks.support_open) })} · {t('محلات متوقفة أو مرفوضة: {value}', { value: n(s.tasks.shops_held) })}</small>
      </section>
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
          <div className={`kpi${s.health.push_backlog ? ' warn' : ''}`}><Icon name="bell" size={22} /><b className="num">{n(s.health.push_backlog)}</b><span>{t('إشعار متأخر أكتر من 5 دقايق')}</span></div>
          <div className="kpi"><Icon name="check" size={22} /><b className="num">{n(s.health.push_sent_24h)}</b><span>{t('إشعار اتبعت آخر 24 ساعة')}</span></div>
          <div className={`kpi${pushWarn ? ' warn' : ''}`}><Icon name="alert" size={22} /><b className="num">{n(s.health.push_failed_24h)}</b><span>{t('إشعار فشل آخر 24 ساعة')}</span></div>
        </div>
      </section>
    </section>
  );
}
