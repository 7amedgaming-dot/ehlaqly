'use client';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { SITE } from '@/lib/site';

export type Referrals = { code: string; joined: number; qualified: number; used: number; available: number; next_pct: number };
const n = (x: number) => x.toLocaleString('ar-EG');

/**
 * «اكسب خصم على باقتك» (QR referrals): the shop's QR and invite code, how many customers it brought,
 * how many count, and the discount on the next monthly payment. The rules are the database's
 * (migration qr_referrals): a new account, a confirmed phone, one finished visit at this shop.
 */
export default function ReferralCard({ shopId, slug, name }: { shopId: string; slug: string; name: string }) {
  const [r, setR] = useState<Referrals | null>(null);
  const [svg, setSvg] = useState('');
  const url = `${SITE}/s/${slug}?r=1`;
  useEffect(() => { void call<Referrals>('shop_referrals', { p_shop: shopId }).then(setR).catch(() => {}); }, [shopId]);
  useEffect(() => { void QRCode.toString(url, { type: 'svg', margin: 1, width: 200, color: { dark: '#1D1B18', light: '#FFFFFF' } }).then(setSvg); }, [url]);
  if (!r) return null;
  const toFree = Math.max(0, 10 - r.available);
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="gift" size={22} />اكسب خصم على باقتك</h2>
      <p style={{ margin: 0 }}>كل زبون جديد يدخل احلقلي من الـ QR بتاعك أو بكود الدعوة = <b>خصم ١٠٪</b> على الشهر الجاي. <b>١٠ زباين = شهر ببلاش.</b></p>
      <div className="row flex-wrap" style={{ alignItems: 'center' }}>
        {svg && <div className="qr-img" style={{ width: 140, background: '#fff', borderRadius: 8, padding: 6 }} dangerouslySetInnerHTML={{ __html: svg }} />}
        <div className="grid gap-1">
          <span className="small muted">كود الدعوة بتاعك</span>
          <b className="num" dir="ltr" style={{ fontSize: 26, letterSpacing: '.12em' }}>{r.code}</b>
          <a className="btn sm ghost" style={{ width: 'auto' }} target="_blank" rel="noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(`نزّل احلقلي واحجز دورك في ${name} من غير ما تستنى:\n${url}\nأو اكتب كود الدعوة ${r.code} في «حسابي».`)}`}>
            <Icon name="share" size={16} />ابعت الدعوة على واتساب</a>
        </div>
      </div>
      <div className="kpi-row">
        <div className="kpi"><b className="num">{n(r.joined)}</b><span>زبون دخل من عندك</span></div>
        <div className="kpi"><b className="num">{n(r.qualified)}</b><span>اتحسبوا</span></div>
        <div className="kpi"><b className="num">{n(r.next_pct)}٪</b><span>خصم الشهر الجاي</span></div>
      </div>
      <span className="small">{r.available >= 10 ? 'معاك شهر ببلاش! هيتخصم أوتوماتيك لما تشترك شهري.' : `فاضل ${n(toFree)} زبون وتاخد شهر ببلاش.`}</span>
      <details>
        <summary className="small"><b>الزبون بيتحسب إمتى؟</b></summary>
        <ul className="small muted" style={{ margin: '6px 0 0', paddingInlineStart: 18, display: 'grid', gap: 4 }}>
          <li>يكون أول مرة يعمل حساب على احلقلي، ويدخل من الـ QR بتاعك أو يكتب كود الدعوة بتاعك.</li>
          <li>يأكد رقم موبايله بكود على واتساب.</li>
          <li>يخلص زيارة واحدة عندك في المحل (حجز اتعمل وخلص).</li>
          <li>كل زبون بيتحسب لمحل واحد بس، ومرة واحدة. والخصم على الاشتراك الشهري، ولحد ١٠٠٪.</li>
        </ul>
      </details>
    </section>
  );
}
