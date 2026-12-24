'use client';
// Admin 4.0 (4.4أ): what احلقلي runs on, from a real read each time (/api/admin/integrations). A read that failed says so;
// a key that is there is shown as a key, never as «connected».
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { sb } from '@/lib/sb';

type Run = { ok: boolean; at: string; url: string; read_at: string | null } | null;
type Job = { name: string; active: boolean; last_ok: string | null; failed_24h: number; late: boolean };
type Status = {
  db: { db_bytes: number; connections: number; max_connections: number; jobs: Job[] | null; checked_at: string };
  github: { ci: Run; uptime: Run; backup: Run; open_prs: number | null };
  site: { sha: string | null; behind: number | null };
  keys: Record<string, boolean>;
};
const HOUR = 3600_000;
const FREE_MB = 500;   // Supabase Free; the owner moves to Pro with the first paying shop
/** `key`: reported by the server as there / not there. Without one, nothing is linked yet. */
const SERVICES: { name: string; key?: string; need: string }[] = [
  { name: 'الإيميل', key: 'mail', need: 'مفتاح Resend' },
  { name: 'رسايل واتساب (BeOn)', key: 'beon', need: 'مفتاح BeOn' },
  { name: 'إشعارات المتصفح', key: 'push', need: 'مفاتيح VAPID' },
  { name: 'إشعارات تطبيق أندرويد (Firebase)', key: 'firebase', need: 'حساب خدمة Firebase' },
  { name: 'المساعد الذكي (حمادة)', key: 'ai', need: 'مفتاح Groq' },
  { name: 'خرائط Google', key: 'google_maps', need: 'قرار من المالك' },
  { name: 'Sentry', need: 'مفتاح قراءة' },
  { name: 'Railway', need: 'مفتاح قراءة للمشروع' },
  { name: 'Google Play', need: 'حساب خدمة بصلاحية قراءة' },
  { name: 'إعلانات Meta', need: 'مفتاح قراءة لحساب الإعلانات' },
  { name: 'Google Analytics وSearch Console', need: 'صلاحية قراءة ومراجعة الخصوصية' },
];
const n = (x: number) => x.toLocaleString(uiLocale());
const when = (x: string) => new Date(x).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

export default function AdminIntegrations() {
  const t = useT();
  const [s, setS] = useState<Status | null | undefined>(undefined);   // undefined = loading, null = could not be read
  const load = useCallback(async () => {
    try {
      const token = (await sb().auth.getSession()).data.session?.access_token;
      const r = await fetch('/api/admin/integrations', { headers: { Authorization: `Bearer ${token ?? ''}` } });
      const j = r.ok ? ((await r.json()) as Status) : null;
      setS(j?.db && j.github && j.site && j.keys ? j : null);
    } catch { setS(null); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set after the answer, not during the effect
  useEffect(() => { void load(); }, [load]);
  if (!s) return <section className="card grid gap-2" aria-label={t('التكاملات')}><b>{t('التكاملات')}</b>
    <p className="muted small" role="status">{s === null ? t('الأرقام مش متاحة دلوقتي.') : t('بنحسب الأرقام...')}</p>
    {s === null && <button type="button" className="btn sm ghost" onClick={() => { setS(undefined); void load(); }}>{t('جرّب تاني')}</button>}</section>;

  const unknown = t('غير متاح');
  const row = (key: string, label: string, value: string, warn: boolean, note?: string, href?: string) => (
    <li key={key} className="grid" data-status={key} data-warn={warn || undefined}>
      <span className="between wrap"><span>{label}</span><b className="row" style={{ gap: 6 }}>{warn && <Icon name="alert" size={18} />}{value}</b></span>
      {(note || href) && <span className="small muted">{note}{href && <> · <a href={href} target="_blank" rel="noopener noreferrer">{t('افتح على GitHub')}</a></>}</span>}
    </li>);
  // a scheduled run that stopped coming is as bad as one that failed
  const run = (key: string, label: string, r: Run, maxHours?: number) => {
    if (!r) return row(key, label, unknown, false);
    const old = !!maxHours && Date.parse(s.db.checked_at) - Date.parse(r.at) > maxHours * HOUR;
    return row(key, label, !r.ok ? t('ما نجحش') : old ? t('متأخر') : t('نجح'), !r.ok || old, t('آخر مرة: {time}', { time: when(r.at) }), r.url);
  };
  const { db, github, site } = s;
  const mb = Math.round(db.db_bytes / 1024 / 1024);
  const bad = db.jobs?.filter((j) => !j.active || j.late || j.failed_24h > 0) ?? [];
  const reads = [github.ci, github.uptime, github.backup].flatMap((x) => (x?.read_at ? [x.read_at] : [])).sort();
  return (
    <>
      <section className="card grid gap-2" aria-label={t('الموقع وGitHub')}>
        <b>{t('الموقع وGitHub')}</b>
        <ul className="grid gap-2">
          {row('site', t('النسخة اللي على الموقع'), site.sha ? site.sha.slice(0, 8) : unknown, false,
            site.behind == null ? undefined : site.behind ? t('{n} تعديل مدموج ولسه ما اتنشرش', { n: n(site.behind) }) : t('آخر نسخة مدموجة'))}
          {run('uptime', t('فحص الموقع (كل 3 ساعات)'), github.uptime, 8)}
          {run('backup', t('النسخة الاحتياطية (كل يوم)'), github.backup, 30)}
          {run('ci', t('اختبارات الكود'), github.ci)}
          {row('prs', t('طلبات دمج مفتوحة'), github.open_prs == null ? unknown : n(github.open_prs), false)}
        </ul>
        <small className="muted">{reads.length ? t('اتقرا من GitHub: {time}. بيتحدّث كل 10 دقايق.', { time: when(reads[0]) }) : t('ماقدرناش نقرا GitHub دلوقتي.')}</small>
      </section>
      <section className="card grid gap-2" aria-label={t('قاعدة البيانات')}>
        <b>{t('قاعدة البيانات')}</b>
        <ul className="grid gap-2">
          {row('size', t('الحجم'), t('{n} ميجا', { n: n(mb) }), mb >= FREE_MB * 0.8, t('حد الباقة المجانية {n} ميجا', { n: n(FREE_MB) }))}
          {row('connections', t('الاتصالات المفتوحة'), t('{part} من {of}', { part: n(db.connections), of: n(db.max_connections) }), db.connections >= db.max_connections * 0.8)}
          {row('jobs', t('المهام المجدولة'), !db.jobs ? unknown : bad.length ? t('{n} محتاجة مراجعة', { n: n(bad.length) }) : t('{n} شغالة في ميعادها', { n: n(db.jobs.length) }), bad.length > 0)}
          {bad.map((j) => <li key={j.name} className="small muted" data-job={j.name}><bdi dir="ltr">{j.name}</bdi>: {[
            !j.active && t('متوقفة'), j.late && t('متأخرة'), j.failed_24h > 0 && t('فشلت {n} مرة آخر 24 ساعة', { n: n(j.failed_24h) }),
            j.last_ok ? t('آخر مرة نجحت: {time}', { time: when(j.last_ok) }) : t('لسه ما نجحتش'),
          ].filter(Boolean).join(t('، '))}</li>)}
        </ul>
        <small className="muted">{t('اتقرا: {time}', { time: when(db.checked_at) })}</small>
      </section>
      <section className="card grid gap-2" aria-label={t('خدمات تانية')}>
        <b>{t('خدمات تانية')}</b>
        <small className="muted">{t('«المفتاح موجود» يعني محطوط على السيرفر. مش معناها إننا جرّبنا الخدمة دلوقتي.')}</small>
        <ul className="grid gap-2">{SERVICES.map((x) => (x.key && s.keys[x.key]
          ? row(x.name, t(x.name), t('المفتاح موجود'), false)
          : row(x.name, t(x.name), t('مش متوصل'), false, t('محتاج: {what}', { what: t(x.need) }))))}</ul>
      </section>
    </>
  );
}
