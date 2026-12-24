'use client';
// R25.2, Admin 2.0 §19: where the period's new shops came from (the landing link's utm_* / ref tags, admin_signup_sources).
import { useEffect, useState } from 'react';
import { ReportWait } from '@/components/AdminHomeReport';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Row = { source: string | null; campaign: string | null; shops: number; live: number; paying: number };
const n = (x: number) => x.toLocaleString(uiLocale());

export default function AdminSignupSources({ from, to }: { from: string; to: string }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null | undefined>();   // undefined = loading, null = could not be read
  useEffect(() => {
    let active = true;
    setRows(undefined);
    void call<Row[]>('admin_signup_sources', { p_from: from, p_to: to })
      .then((r) => { if (active) setRows(Array.isArray(r) ? r : null); }).catch(() => { if (active) setRows(null); });
    return () => { active = false; };
  }, [from, to]);
  if (!rows) return <ReportWait failed={rows === null} />;
  if (!rows.length) return <p className="muted small" role="status">{t('مفيش محلات جديدة في الفترة دي.')}</p>;
  return (
    <div className="grid gap-2">
      <small className="muted">{t('حسب اللينك اللي صاحب المحل دخل منه. «مش معروف» يعني دخل من غير لينك إعلان، أو اتسجّل قبل 18 ديسمبر 2026.')}</small>
      <ul className="grid gap-2">{rows.map((r) => <li key={`${r.source}|${r.campaign}`} className="grid">
        <b style={{ overflowWrap: 'anywhere' }}>{r.source || r.campaign ? <bdi dir="ltr">{[r.source, r.campaign].filter(Boolean).join(' · ')}</bdi> : t('مش معروف')}</b>
        <span className="small muted">{t('{shops} محل جديد · {live} ظاهر للزباين · {paying} دافع', { shops: n(r.shops), live: n(r.live), paying: n(r.paying) })}</span></li>)}</ul>
    </div>
  );
}
