'use client';
// V4 3.1: presses on Google Play links, APK downloads and browser installs of the period (admin_install_counts).
// Hidden when the numbers can't be read, so it also stays hidden before the migration is applied.
import { useEffect, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Row = { kind: string; device: string; n: number };
type Counts = { since: string | null; rows: Row[] };
const KINDS = [
  { key: 'play_open', label: 'ضغطة على لينك Google Play' }, { key: 'apk_download', label: 'ضغطة تحميل ملف APK' },
  { key: 'pwa_installed', label: 'تثبيت من المتصفح' },
];
const DEVICE: Record<string, string> = { android: 'أندرويد', iphone: 'آيفون', computer: 'كمبيوتر' };
const n = (x: number) => x.toLocaleString(uiLocale());

export default function AdminInstalls({ from, to }: { from: string; to: string }) {
  const t = useT();
  const [counts, setCounts] = useState<Counts | null>(null);
  useEffect(() => {
    let active = true;
    void call<Counts>('admin_install_counts', { p_from: from, p_to: to })
      .then((r) => { if (active) setCounts(Array.isArray(r?.rows) ? r : null); }).catch(() => { if (active) setCounts(null); });
    return () => { active = false; };
  }, [from, to]);
  if (!counts) return null;
  const counted = !!counts.since && to >= counts.since;   // before the first count the number is unknown, not zero
  return (
    <section className="card grid gap-2" aria-label={t('تحميل التطبيق')}>
      <b>{t('تحميل التطبيق')}</b>
      {(!counts.since || from < counts.since) && <small className="muted">{counts.since
        ? t('العد بدأ يوم {day}. اللي قبله غير متاح.', { day: new Date(`${counts.since}T12:00:00Z`).toLocaleDateString(uiLocale(), { dateStyle: 'medium' }) })
        : t('العد لسه بادئ، ومفيش حاجة اتسجلت.')}</small>}
      <ul className="grid gap-2">
        {KINDS.map((k) => {
          const rows = counts.rows.filter((r) => r.kind === k.key);
          return <li key={k.key} className="grid" data-install={k.key}>
            <span className="between"><span>{t(k.label)}</span><b className="num" style={{ whiteSpace: 'nowrap' }}>{counted ? n(rows.reduce((a, r) => a + r.n, 0)) : t('غير متاح')}</b></span>
            {rows.length > 0 && <span className="small muted">{rows.map((r) => `${t(DEVICE[r.device] ?? r.device)}: ${n(r.n)}`).join(t('، '))}</span>}
          </li>;
        })}
        <li className="grid" data-install="play_installs">
          <span className="between"><span>{t('تثبيت فعلي من Google Play')}</span><b style={{ whiteSpace: 'nowrap' }}>{t('غير متاح')}</b></span>
          <span className="small muted">{t('الرقم ده موجود في Google Play Console بس.')}</span>
        </li>
      </ul>
      <small className="muted">{t('الضغطة مش معناها إن التطبيق اتثبّت. والآيفون مش بيبلّغنا لما حد يضيف احلقلي للشاشة الرئيسية.')}</small>
    </section>
  );
}
