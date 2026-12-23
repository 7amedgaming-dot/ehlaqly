'use client';
// V4 3.2: visits of the period by device and source (admin_site_visits).
// Hidden when the numbers can't be read, so it also stays hidden before the migration is applied.
import { useEffect, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Part = { key: string; visits: number };
type Visits = { since: string | null; visits: number; visitors: number; devices: Part[]; sources: Part[] };
const NAMES: Record<string, string> = {
  app: 'تطبيق الأندرويد', android: 'أندرويد', iphone: 'آيفون', computer: 'كمبيوتر',
  direct: 'مباشر', google: 'جوجل', facebook: 'فيسبوك', instagram: 'إنستجرام', tiktok: 'تيك توك', whatsapp: 'واتساب', youtube: 'يوتيوب', other: 'مواقع تانية',
};
const n = (x: number) => x.toLocaleString(uiLocale());

export default function AdminVisits({ from, to }: { from: string; to: string }) {
  const t = useT();
  const [data, setData] = useState<Visits | null>(null);
  useEffect(() => {
    let active = true;
    void call<Visits>('admin_site_visits', { p_from: from, p_to: to })
      .then((r) => { if (active) setData(Array.isArray(r?.devices) && Array.isArray(r.sources) ? r : null); }).catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, [from, to]);
  if (!data) return null;
  const counted = !!data.since && to >= data.since;   // before the first count the number is unknown, not zero
  const total = (x: number) => <b className="num" style={{ whiteSpace: 'nowrap' }}>{counted ? n(x) : t('غير متاح')}</b>;
  const parts = (rows: Part[]) => rows.map((r) => `${t(NAMES[r.key] ?? r.key)}: ${n(r.visits)}`).join(t('، '));
  return (
    <section className="card grid gap-2" aria-label={t('زيارات الموقع')}>
      <b>{t('زيارات الموقع')}</b>
      {(!data.since || from < data.since) && <small className="muted">{data.since
        ? t('العد بدأ يوم {day}. اللي قبله غير متاح.', { day: new Date(`${data.since}T12:00:00Z`).toLocaleDateString(uiLocale(), { dateStyle: 'medium' }) })
        : t('العد لسه بادئ، ومفيش حاجة اتسجلت.')}</small>}
      <ul className="grid gap-2">
        <li className="between" data-visits="visitors"><span>{from === to ? t('أجهزة زارت الموقع') : t('أجهزة زارت الموقع (مجموع الأيام)')}</span>{total(data.visitors)}</li>
        <li className="between" data-visits="visits"><span>{t('زيارات')}</span>{total(data.visits)}</li>
        {data.devices.length > 0 && <li className="grid" data-visits="devices"><span>{t('الزيارات حسب الجهاز')}</span><span className="small muted">{parts(data.devices)}</span></li>}
        {data.sources.length > 0 && <li className="grid" data-visits="sources"><span>{t('الزيارات جت منين')}</span><span className="small muted">{parts(data.sources)}</span></li>}
      </ul>
      <small className="muted">{t('الجهاز بيتحسب مرة كل يوم، فاللي دخل 3 أيام متحسب 3. والزيارة الجديدة بتبدأ بعد نص ساعة من غير استخدام. صفحات الأدمن مش محسوبة.')}</small>
    </section>
  );
}
