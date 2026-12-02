'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import { loadFailed } from '@/components/ui';
import QRCode from 'qrcode';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { SITE } from '@/lib/site';

export type Reward = { kind: 'customers' | 'invite' | 'invited'; months: number; status: 'pending' | 'applied' | 'refused'; note: string; at: string };
export type Referrals = { code: string; rewards_on: boolean; joined: number; qualified: number; counted: number; toward: number; months: number;
  used: number; available: number; next_pct: number; rewards: Reward[] };
const n = (x: number) => x.toLocaleString(uiLocale());
const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });
const KIND = { customers: '١٠ زباين جداد', invite: 'دعيت محل', invited: 'اشتركت بكود دعوة' } as const;
const STATUS = { pending: 'هتتضاف مع اشتراكك الجاي', applied: 'اتضافت', refused: 'اترفضت' } as const;

/**
 * «اكسب شهور ببلاش» (QR referrals): the shop's QR and invite code, how many new customers it brought,
 * how far it is from the next free month, and the log of its rewards. The rules are the database's
 * (migration referral_rewards_and_promo_codes): every 10 new customers with a confirmed phone and one
 * finished visit at this shop = one free month. Old 10 % credits a shop earned before stay usable.
 */
export default function ReferralCard({ shopId, slug, name }: { shopId: string; slug: string; name: string }) {
  const t = useT();
  const [r, setR] = useState<Referrals | null>(null);
  const [svg, setSvg] = useState('');
  const url = `${SITE}/s/${slug}?r=1`;
  useEffect(() => { void call<Referrals>('shop_referrals', { p_shop: shopId }).then(setR).catch(loadFailed()); }, [shopId]);
  useEffect(() => { void QRCode.toString(url, { type: 'svg', margin: 1, width: 200, color: { dark: '#1D1B18', light: '#FFFFFF' } }).then(setSvg); }, [url]);
  if (!r) return null;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="gift" size={22} />{t('اكسب شهور ببلاش')}</h2>
      {r.rewards_on
        ? <p style={{ margin: 0 }}>{t('كل')} <b>{t('١٠ زباين جداد')}</b> {t('يدخلوا احلقلي من الـ QR بتاعك أو بكود الدعوة ويخلصوا أول خدمة عندك =')} <b>{t('شهر ببلاش')}</b> {t('على باقتك.')}</p>
        : <p className="note warn" style={{ margin: 0 }}><span>{t('باقة سيستم مالهاش مكافآت دعوة.')}</span></p>}
      <div className="row flex-wrap" style={{ alignItems: 'center' }}>
        {svg && <div className="qr-img" style={{ width: 140, background: '#fff', borderRadius: 8, padding: 6 }} dangerouslySetInnerHTML={{ __html: svg }} />}
        <div className="grid gap-1">
          <span className="small muted">{t('كود الدعوة بتاعك')}</span>
          <b className="num" dir="ltr" style={{ fontSize: 26, letterSpacing: '.12em' }}>{r.code}</b>
          <a className="btn sm ghost" style={{ width: 'auto' }} target="_blank" rel="noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(`نزّل احلقلي واحجز دورك في ${name} من غير ما تستنى:\n${url}\nأو اكتب كود الدعوة ${r.code} في «حسابي».`)}`}>
            <Icon name="share" size={16} />{t('ابعت الدعوة على واتساب')}</a>
        </div>
      </div>
      <div className="kpi-row">
        <div className="kpi"><b className="num">{n(r.joined)}</b><span>{t('زبون دخل من عندك')}</span></div>
        <div className="kpi"><b className="num">{n(r.toward)} {t('/ ١٠')}</b><span>{t('للشهر الببلاش الجاي')}</span></div>
        <div className="kpi"><b className="num">{n(r.months)}</b><span>{t('شهر ببلاش كسبته')}</span></div>
      </div>
      {r.rewards_on && <span className="small">{t('فاضل')} {n(10 - r.toward)} {t('زبون وتاخد شهر ببلاش.')}</span>}
      {r.available > 0 && <p className="note ok" style={{ margin: 0 }}><Icon name="gift" size={18} /><span>{t('معاك رصيد قديم: خصم')} {n(r.next_pct)}{t('٪ على الاشتراك الشهري الجاي.')}</span></p>}
      {r.rewards.length > 0 && (
        <details>
          <summary className="small"><b>{t('سجل المكافآت')}</b></summary>
          <ul className="small muted" style={{ margin: '6px 0 0', paddingInlineStart: 18, display: 'grid', gap: 4 }}>
            {r.rewards.map((w, i) => <li key={i}>{day(w.at)} · {t(KIND[w.kind])} · {n(w.months)} {t('شهر ·')} {t(STATUS[w.status])}</li>)}
          </ul>
        </details>
      )}
      <details>
        <summary className="small"><b>{t('الزبون بيتحسب إمتى؟')}</b></summary>
        <ul className="small muted" style={{ margin: '6px 0 0', paddingInlineStart: 18, display: 'grid', gap: 4 }}>
          <li>{t('يكون أول مرة يعمل حساب على احلقلي، ويدخل من الـ QR بتاعك أو يكتب كود الدعوة بتاعك.')}</li>
          <li>{t('يأكد رقم موبايله بكود على واتساب.')}</li>
          <li>{t('يخلص أول خدمة عندك في المحل (حجز اتعمل وخلص).')}</li>
          <li>{t('كل زبون بيتحسب لمحل واحد بس، ومرة واحدة. الشهر الببلاش بيتضاف لوحده كل ما تكمّل ١٠.')}</li>
        </ul>
      </details>
    </section>
  );
}
