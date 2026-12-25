'use client';
// R24.4: how much «حمادة» was asked in the period, what the model used and how often he could not answer (admin_ai_usage). Counts only.
import { useEffect, useState } from 'react';
import { ReportWait } from '@/components/AdminHomeReport';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Row = { role: 'admin' | 'barber' | 'customer'; result: 'saved' | 'model' | 'backup' | 'failed' | 'limit'; engine: string; asked: number; tokens: number };
type Usage = { since: string | null; rows: Row[] };
const ROLES = [['customer', 'الزباين'], ['barber', 'الحلاقين'], ['admin', 'الأدمن والمعاينة']] as const;
const RESULTS = [['saved', 'ردود محفوظة'], ['model', 'رد الـAI'], ['backup', 'رد بديل من غير AI'], ['failed', 'ما ردّش'], ['limit', 'وقفهم حد اليوم']] as const;
const n = (x: number) => x.toLocaleString(uiLocale());
const sum = (rows: Row[], key: 'asked' | 'tokens' = 'asked') => rows.reduce((a, r) => a + r[key], 0);

export default function AdminAiUsage({ from, to }: { from: string; to: string }) {
  const t = useT();
  const [usage, setUsage] = useState<Usage | null | undefined>();   // undefined = loading, null = could not be read
  useEffect(() => {
    let active = true;
    setUsage(undefined);
    void call<Usage>('admin_ai_usage', { p_from: from, p_to: to })
      .then((r) => { if (active) setUsage(Array.isArray(r?.rows) ? r : null); }).catch(() => { if (active) setUsage(null); });
    return () => { active = false; };
  }, [from, to]);
  if (!usage) return <ReportWait failed={usage === null} />;
  const { since, rows } = usage, all = sum(rows);
  const engines = [...new Set(rows.filter((r) => r.result === 'model').map((r) => r.engine))]
    .map((id) => ({ id, rows: rows.filter((r) => r.engine === id) })).sort((a, b) => sum(b.rows) - sum(a.rows));
  return (
    <div className="grid gap-3">
      <small className="muted">{t('أعداد بس، من غير نص الأسئلة ولا مين سأل.')}</small>
      {(!since || from < since) && <small className="muted">{since
        ? t('العد بدأ يوم {day}. اللي قبله غير متاح.', { day: new Date(`${since}T12:00:00Z`).toLocaleDateString(uiLocale(), { dateStyle: 'medium' }) })
        : t('العد لسه بادئ، ومفيش أسئلة اتسجلت.')}</small>}
      {since && all === 0 && to >= since && <span className="small muted">{t('مفيش أسئلة في الفترة دي.')}</span>}
      {all > 0 && <div className="grid gap-1">
        <div className="between"><b>{t('كل الأسئلة')}</b><b className="num">{n(all)}</b></div>
        {RESULTS.map(([key, label]) => { const x = sum(rows.filter((r) => r.result === key)); return x > 0 && <div key={key} className="between small"><span>{t(label)}</span><span className="num">{n(x)} ({n(Math.round((100 * x) / all))}%)</span></div>; })}
      </div>}
      {ROLES.map(([role, label]) => { const mine = rows.filter((r) => r.role === role); return mine.length > 0 && <div key={role} className="grid gap-1">
        <div className="between"><b>{t(label)}</b><span className="num">{n(sum(mine))}</span></div>
        <span className="small muted">{RESULTS.flatMap(([key, name]) => { const x = sum(mine.filter((r) => r.result === key)); return x > 0 ? [`${t(name)}: ${n(x)}`] : []; }).join(' · ')}</span>
      </div>; })}
      {engines.length > 0 && <div className="grid gap-1">
        <b>{t('استهلاك الـAI')}</b>
        {engines.map((e) => <div key={e.id} className="small"><bdi dir="ltr" style={{ overflowWrap: 'anywhere' }}>{e.id}</bdi><br /><span className="muted">{t('{n} رد، {tokens} توكن', { n: n(sum(e.rows)), tokens: n(sum(e.rows, 'tokens')) })}</span></div>)}
      </div>}
    </div>
  );
}
