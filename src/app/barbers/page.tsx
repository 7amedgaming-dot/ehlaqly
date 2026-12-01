import type { Metadata } from 'next';
import Link from 'next/link';
import Icon from '@/components/Icon';
import { formatPlanEgp, PLAN_BASICS, PLAN_COPY, TIER_LABEL } from '@/lib/catalog';
import { cheapestMonthly, launchOffer, planLabel, staffText, ticketsText } from '@/lib/plans';
import { getPlans } from '@/lib/server/plans';
import { SiteFooter } from '@/components/DocPage';
import HomeLogo from '@/components/HomeLogo';

// Prices come from the database (plans_public), refreshed every 5 minutes: no price is written in the code.
export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const from = cheapestMonthly((await getPlans()) ?? []);
  const title = 'احلقلي للحلاقين · سيستم دور وكراسي وحسابات لمحلك';
  const description = `نظّم دور محلك، واعرف كل كرسي بيعمل كام، وخلّي الزباين يحجزوا من بيوتهم.${from ? ` من ${formatPlanEgp(from)} في الشهر.` : ''}`;
  return {
    title, description,
    openGraph: { title, description, url: '/barbers', siteName: 'احلقلي', locale: 'ar_EG', type: 'website', images: ['/brand/logo.png'] },
  };
}

const POINTS = [
  { icon: 'users', t: 'المحل مش هيتزحم على الفاضي', d: 'الزبون بيحجز من بيته وييجي على دوره، فالكنبة بتفضى والناس بترجع تاني.' },
  { icon: 'chair', t: 'كل كرسي قدامك', d: 'مين بيحلق، وفاضل قد إيه، ومين عليه الدور. بضغطة «خلص» الدور بيتحرك لوحده.' },
  { icon: 'cash', t: 'حساباتك من غير ورقة', d: 'إيراد اليوم، وكل صنايعي عمل كام ونسبته، وتقرير آخر اليوم على واتساب.' },
  { icon: 'gift', t: 'املى الأوقات الهادية', d: 'اعمل عرض من 12 لـ 3 الضهر بضغطة، والزباين القريبين يشوفوه.' },
  { icon: 'tv', t: 'شاشة للدور في المحل', d: 'افتحها على أي تابلت أو تليفزيون، والزبون يشوف رقمه ويدخل الدور بالـ QR.' },
  { icon: 'star', t: 'تقييمات حقيقية', d: 'محدش يقيّمك غير زبون حلق عندك فعلًا.' },
];

export default async function BarbersPage() {
  const plans = await getPlans();
  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-wrap lp-top-in">
          <HomeLogo />
          <Link href="/barber" className="btn sm">سجّل محلك</Link>
        </div>
      </header>
      <section className="lp-hero">
        <div className="lp-wrap" style={{ maxWidth: 760 }}>
          <div className="lp-hero-text">
            <h1>محلك منظّم، <em>والزباين جاية على دورها.</em></h1>
            <p>سيستم دور وكراسي وحسابات لمحلك، والزباين يحجزوا من بيوتهم.{plans ? ` من ${formatPlanEgp(cheapestMonthly(plans)!)} بس في الشهر.` : ''}</p>
            <div className="lp-cta">
              <Link href="/barber" className="btn lg">سجّل محلك</Link>
              <a href="#prices" className="btn lg ghost">شوف الأسعار</a>
            </div>
          </div>
        </div>
      </section>
      <section className="lp-sec alt">
        <div className="lp-wrap">
          <h2 className="lp-h2">ليه احلقلي؟</h2>
          <div className="lp-why three">
            {POINTS.map((p) => (
              <div key={p.t}><Icon name={p.icon} size={30} /><b>{p.t}</b><p>{p.d}</p></div>
            ))}
          </div>
        </div>
      </section>
      <section className="lp-sec" id="prices">
        <div className="lp-wrap">
          <h2 className="lp-h2">الأسعار</h2>
          <p className="muted" style={{ marginTop: -12 }}>الأبليكيشن ببلاش للزباين دايمًا. الاشتراك للمحل بس، على حسب نوع المحل وعدد العملاء في الشهر. <b>السنة بتمن 10 شهور بس.</b></p>
          {!plans ? (
            <p className="note warn"><span>الأسعار مش متاحة دلوقتي. جرّب كمان شوية، أو كلّمنا على واتساب.</span></p>
          ) : (
          <div className="plans">
            {plans.map((p) => (
              <div key={p.key} className={`plan${p.key === 'pro' ? ' pop' : ''}`}>
                {p.key === 'pro' && <span className="plan-tag">الأكتر طلبًا</span>}
                <span className="tier-no row" style={{ gap: 6 }}>{p.icon && <Icon name={p.icon} size={16} />}{planLabel(p)}</span>
                <b className="plan-name">{p.name}</b>
                <span className="muted small">{PLAN_COPY[p.key]?.blurb}</span>
                <div className="plan-price"><b className="num">{formatPlanEgp(p.month.egp)}</b><span>/ شهر</span></div>
                {launchOffer(p) ? <span className="pill ok">{launchOffer(p)}</span> : <span className="pill">عروض خاصة من الإدارة</span>}
                <span className="small plan-save">أو {formatPlanEgp(p.year.egp)} في السنة (شهرين ببلاش)</span>
                <ul>
                  <li><Icon name="users" size={16} />{p.public_listing === false ? 'مش بيظهر للزباين ولا بياخد طلبات المنصة' : ticketsText(p)}</li>
                  {staffText(p) && <li><Icon name="chair" size={16} />{staffText(p)}</li>}
                  {(PLAN_COPY[p.key]?.extras ?? []).map((x) => <li key={x}><Icon name="check" size={16} />{x}</li>)}
                </ul>
              </div>
            ))}
          </div>
          )}
          <ul className="plan-basics" style={{ marginTop: 16 }}>{PLAN_BASICS.map((x) => <li key={x}><Icon name="check" size={16} />كل الباقات: {x}</li>)}</ul>
        </div>
      </section>
      <section className="lp-sec alt">
        <div className="lp-wrap" style={{ maxWidth: 760 }}>
          <h2 className="lp-h2">بتبدأ إزاي؟</h2>
          <ol className="lp-steps">
            <li><span className="lp-step-no">1</span><b>سجّل المحل</b><p>الاسم والمكان والأسعار، في دقيقتين.</p></li>
            <li><span className="lp-step-no">2</span><b>ضيف الصنايعية</b><p>كل واحد يدخل بكود المحل ويشوف كرسيه وحسابه.</p></li>
            <li><span className="lp-step-no">3</span><b>علّق الـ QR</b><p>اطبع البوستر وحطه على الباب، والزباين تبدأ تحجز.</p></li>
          </ol>
          <div className="lp-cta"><Link href="/barber" className="btn lg">سجّل محلك دلوقتي</Link></div>
        </div>
      </section>
      <SiteFooter />
    </div>
  );
}
