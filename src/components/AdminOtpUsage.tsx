'use client';
// V4 3.8: the period's sign-in codes, asked for / used / not sent (admin_otp_usage). Counts only, no numbers or addresses.
// Hidden when the numbers can't be read, so it also stays hidden before the migration is applied.
import { useEffect, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Row = { purpose: string; requested: number; confirmed: number; failed: number };
type Usage = { since: string | null; rows: Row[] };
const LABEL: Record<string, string> = {
  signup: 'تسجيل أو حجز برقم الموبايل', reset: 'نسيت كلمة السر (موبايل)', link: 'ربط رقم موبايل',
  email_signup: 'تسجيل بالإيميل', email_reset: 'نسيت كلمة السر (إيميل)', email_verify: 'تأكيد الإيميل',
};
const n = (x: number) => x.toLocaleString(uiLocale());
const sum = (rows: Row[], key: 'requested' | 'confirmed' | 'failed') => rows.reduce((a, r) => a + r[key], 0);

export default function AdminOtpUsage({ from, to }: { from: string; to: string }) {
  const t = useT();
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => {
    let active = true;
    void call<Usage>('admin_otp_usage', { p_from: from, p_to: to })
      .then((r) => { if (active) setUsage(Array.isArray(r?.rows) ? r : null); }).catch(() => { if (active) setUsage(null); });
    return () => { active = false; };
  }, [from, to]);
  if (!usage) return null;
  const line = (rows: Row[]) => {
    const asked = sum(rows, 'requested'), used = sum(rows, 'confirmed');
    return t('{asked} اتطلب · {used} اتأكد ({pct}%) · {failed} ما اتبعتش',
      { asked: n(asked), used: n(used), pct: n(asked ? Math.round((100 * used) / asked) : 0), failed: n(sum(rows, 'failed')) });
  };
  const mail = (r: Row) => r.purpose.startsWith('email_');
  return (
    <section className="card grid gap-2" aria-label={t('أكواد التحقق')}>
      <b>{t('أكواد التحقق')}</b>
      <small className="muted">{t('اللي يطلب الكود مرتين بيتحسب مرتين. «ما اتبعتش» يعني خدمة الرسايل رفضت الكود.')}</small>
      {(!usage.since || from < usage.since) && <small className="muted">{usage.since
        ? t('العد بدأ يوم {day}. اللي قبله غير متاح.', { day: new Date(`${usage.since}T12:00:00Z`).toLocaleDateString(uiLocale(), { dateStyle: 'medium' }) })
        : t('العد لسه بادئ، ومفيش أكواد اتسجلت.')}</small>}
      {usage.since && usage.rows.length === 0 && to >= usage.since && <span className="small muted">{t('مفيش أكواد في الفترة دي.')}</span>}
      {[{ title: t('أكواد الموبايل'), rows: usage.rows.filter((r) => !mail(r)) }, { title: t('أكواد الإيميل'), rows: usage.rows.filter(mail) }]
        .filter((g) => g.rows.length > 0).map((g) => <div key={g.title} className="grid gap-1">
          <b>{g.title}</b>
          <span className="small">{line(g.rows)}</span>
          {g.rows.length > 1 && <ul className="grid gap-1">{g.rows.map((r) => <li key={r.purpose} className="small muted">{t(LABEL[r.purpose] ?? r.purpose)}: {line([r])}</li>)}</ul>}
        </div>)}
    </section>
  );
}
