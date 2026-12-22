'use client';
// R25.2, Admin 2.0 §19: where the period's new shops came from (the landing link's utm_* / ref tags, admin_signup_sources).
// Hidden until there is data, so it also stays hidden before the migration is applied.
import { useEffect, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Row = { source: string | null; campaign: string | null; shops: number; live: number; paying: number };
const n = (x: number) => x.toLocaleString(uiLocale());

export default function AdminSignupSources({ from, to }: { from: string; to: string }) {
  const t = useT();
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    let active = true;
    void call<Row[]>('admin_signup_sources', { p_from: from, p_to: to })
      .then((r) => { if (active) setRows(Array.isArray(r) ? r : []); }).catch(() => { if (active) setRows([]); });
    return () => { active = false; };
  }, [from, to]);
  if (!rows.length) return null;
  return (
    <section className="card grid gap-2" aria-label={t('المحلات الجديدة جت منين')}>
      <b>{t('المحلات الجديدة جت منين')}</b>
      <small className="muted">{t('حسب اللينك اللي صاحب المحل دخل منه. «مش معروف» يعني دخل من غير لينك إعلان، أو اتسجّل قبل 18 ديسمبر 2026.')}</small>
      <ul className="grid gap-2">{rows.map((r) => <li key={`${r.source}|${r.campaign}`} className="grid">
        <b style={{ overflowWrap: 'anywhere' }}>{r.source || r.campaign ? <bdi dir="ltr">{[r.source, r.campaign].filter(Boolean).join(' · ')}</bdi> : t('مش معروف')}</b>
        <span className="small muted">{t('{shops} محل جديد · {live} ظاهر للزباين · {paying} دافع', { shops: n(r.shops), live: n(r.live), paying: n(r.paying) })}</span></li>)}</ul>
    </section>
  );
}
