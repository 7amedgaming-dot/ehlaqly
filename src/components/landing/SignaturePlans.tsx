'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePrefs } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import type { PublicPlan } from '@/lib/plans';
import { PLAN_COPY } from '@/lib/catalog';
import { FEATURE_ROWS, hasFeature } from '@/lib/desk-access';

/** Read the active public catalogue only; this is not subscription checkout. */
export default function SignaturePlans() {
  const { prefs, t } = usePrefs();
  const en = prefs.lang === 'en';
  const ref = useRef<HTMLElement>(null);
  const [plans, setPlans] = useState<PublicPlan[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [cycle, setCycle] = useState<'month'|'year'>('month');
  useEffect(() => {
    let live = true, started = false;
    const load = () => {
      if (started) return;
      started = true;
      void call<PublicPlan[]>('plans_public').then(list => {
        if (live) setPlans(Array.isArray(list) ? list.filter(p => !p.signup_hidden && Number.isFinite(p.month?.egp) && Number.isFinite(p.year?.egp)) : []);
      }).catch(() => {}).finally(() => { if (live) setLoaded(true); });
    };
    if (!ref.current || !('IntersectionObserver' in window)) { load(); return () => { live = false; }; }
    const io = new IntersectionObserver(entries => { if (entries.some(e=>e.isIntersecting)) { load(); io.disconnect(); } }, {rootMargin:'250px'});
    io.observe(ref.current);
    return () => { live=false; io.disconnect(); };
  }, []);
  const n = (value:number) => value.toLocaleString(en?'en-GB':'ar-EG');
  return <section id="prices" ref={ref} className="signature-section signature-band">
    <div className="signature-wrap">
      <div className="signature-heading"><span className="signature-eyebrow">PLANS / SCALE</span><h2>{en?'Ehlaqly grows with your business':'احلقلي بيتطور مع شغلك'}</h2><p>{en?'Choose according to your needs. System Only is for internal management, without online bookings or customer listing.':'اختار حسب احتياج محلك. باقة System Only للإدارة الداخلية بدون ظهور للزبائن أو حجوزات أونلاين.'}</p></div>
      <div className="signature-switch" aria-label={en?'Billing period':'مدة الاشتراك'}>{(['month','year'] as const).map(c=><button key={c} type="button" aria-pressed={cycle===c} onClick={()=>setCycle(c)}>{c==='month'?(en?'Monthly':'شهري'):(en?'Yearly':'سنوي')}</button>)}</div>
      {!loaded && <p role="status">{en?'Loading active plans…':'بنحمّل الباقات المتاحة…'}</p>}
      {loaded && !plans?.length && <p role="status">{en?'Prices are currently unavailable. See the barber plans page or contact support.':'الأسعار مش متاحة دلوقتي. راجع صفحة الحلاقين أو تواصل مع الدعم.'}</p>}
      <div className="signature-plan-grid">{plans?.map(p=><article className="signature-plan" key={p.key}>
        <span className="signature-eyebrow">{p.name_en||p.key}</span><h3>{en?p.name_en||p.name:p.name}</h3>
        <p className="signature-price">{p[cycle].list_egp ? <><s>{n(p[cycle].list_egp)}</s> </> : null}<b>{n(p[cycle].egp)}</b> {en?'EGP':'جنيه'} <small>/ {cycle==='month'?(en?'month':'شهر'):(en?'year':'سنة')}</small></p>
        <p>{p.description ? t(p.description) : t(PLAN_COPY[p.key]?.blurb)}</p>
        <details><summary>{en?'Plan details':'تفاصيل الباقة'}</summary>
          <ul>
            <li>{p.public_listing===false||p.key==='system'?(en?'Internal management only':'إدارة داخلية فقط'):p.monthly_tickets==null?(en?'No monthly booking limit':'حجوزات بدون حد شهري'):(en?'Monthly bookings: ':'الحجوزات الشهرية: ')+n(p.monthly_tickets)}</li>
            {p.max_staff!=null&&<li>{en?'Staff: ':'العمال: '}{n(p.max_staff)}</li>}
            {p.max_chairs!=null&&<li>{en?'Chairs: ':'الكراسي: '}{n(p.max_chairs)}</li>}
          </ul>
        </details>
        <Link href="/login?as=barber" className="btn ghost">{en?'Register your shop':'سجل محلك الآن'}</Link>
      </article>)}</div>
      {!!plans?.length && plans.every(p=>Array.isArray(p.features)) && <details className="signature-compare"><summary>{en?'Compare plans':'قارن الباقات'}</summary><table><thead><tr><th scope="col">{en?'Feature':'الميزة'}</th>{plans.map(p=><th scope="col" key={p.key}>{en?p.name_en||p.name:p.name}</th>)}</tr></thead><tbody>{FEATURE_ROWS.map(r=><tr key={r.label}><th scope="row">{t(r.label)}</th>{plans.map(p=><td key={p.key}>{hasFeature(p.mode,p.tier,r.needs,p.features)&&!(p.key==='system'&&r.needs.includes('requests'))?(en?'Included':'متاح'):(en?'Not included':'غير متاح')}</td>)}</tr>)}</tbody></table></details>}
      <Link href="/barbers#prices" className="signature-text-link">{en?'Explore plans and details':'شوف الباقات والتفاصيل'}</Link>
    </div>
  </section>;
}
