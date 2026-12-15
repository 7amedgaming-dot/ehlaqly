'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import AdminReportExport from '@/components/AdminReportExport';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';
import { campaignSummary, rewardSummary, type MarketingCampaign, type MarketingReward } from '@/lib/admin-marketing-summary';

export default function AdminMarketingSummary() {
  const t = useT();
  const [data, setData] = useState<{ campaigns: MarketingCampaign[]; rewards: MarketingReward[] } | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void Promise.all([
      call<MarketingCampaign[]>('admin_campaigns'),
      call<{ rewards: MarketingReward[] }>('admin_referral_settings'),
    ]).then(([campaigns, referrals]) => {
      if (!Array.isArray(campaigns) || !Array.isArray(referrals?.rewards)) throw new Error('Invalid marketing summary');
      if (active) setData({ campaigns, rewards: referrals.rewards });
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [revision]);
  const title = t('ملخص التسويق والدعوات');
  const scope = t('آخر 50 حملة كوبونات وآخر 100 مكافأة دعوة كحد أقصى؛ مش مرتبط بفترة الأرقام فوق.');
  const fmt = (x: number) => x.toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
  if (!data) return <section className="card grid gap-2" aria-label={title}>
    <b>{title}</b><p className="muted small" role="status">{t(error ? 'الأرقام مش متاحة دلوقتي.' : 'بنحسب الأرقام...')}</p>
    {error && <button type="button" className="btn ghost" onClick={() => { setError(false); setRevision(v => v + 1); }}>{t('حاول تاني')}</button>}
  </section>;
  const c = campaignSummary(data.campaigns, Date.now());
  const r = rewardSummary(data.rewards);
  const campaignRows: [string, number][] = [
    [t('الحملات في الملخص'), c.campaigns], [t('الحملات الشغالة'), c.active],
    [t('كوبونات صادرة'), c.issued], [t('كوبونات على فواتير مدفوعة'), c.paid],
    [t('كوبونات في انتظار الدفع'), c.pending], [t('ميزانية خصومات الكوبونات (جنيه)'), c.budget],
    [t('قيمة الكوبونات الصادرة (جنيه)'), c.allocated], [t('قيمة الكوبونات المستخدمة'), c.redeemed],
  ];
  const rewardRows: [string, number][] = [
    [t('مكافآت دعوة مستنية'), r.pending], [t('مكافآت دعوة اتضافت'), r.applied], [t('مكافآت دعوة اترفضت'), r.refused],
  ];
  return <section className="card grid gap-3" aria-label={title}>
    <h2 className="h3 row"><Icon name="gift" size={22} />{title}</h2>
    <small className="muted">{scope}</small>
    <div className="kpi-grid">
      {campaignRows.map(([label, value]) => <div key={label} className="kpi"><b className="num">{fmt(value)}</b><span>{label}</span></div>)}
    </div>
    <div className="kpi-grid">
      {rewardRows.map(([label, value]) => <div key={label} className="kpi"><b className="num">{fmt(value)}</b><span>{label}</span></div>)}
    </div>
    <p className="muted small">{t('ميزانية وقيمة الكوبونات ليست إنفاق إعلانات أو إيراد محصل. تكلفة اكتساب العميل غير متاحة من البيانات دي.')}</p>
    <AdminReportExport title={title} period={scope} file="ehlaqly-marketing-snapshot" sections={[
      { title: t('حملات الكوبونات'), headers: [t('المؤشر'), t('القيمة')], rows: campaignRows },
      { title: t('مكافآت الدعوات'), headers: [t('المؤشر'), t('القيمة')], rows: rewardRows },
    ]} />
    <a className="btn ghost" href="#payments">{t('حملات الكوبونات')}</a>
  </section>;
}
