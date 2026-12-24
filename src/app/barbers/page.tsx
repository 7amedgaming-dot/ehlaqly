import type { Metadata } from 'next';
import Link from 'next/link';
import { SeoFooter, SeoHeader } from '@/components/landing/SeoChrome';
import Icon from '@/components/Icon';
import { formatPlanEgp, PLAN_COPY } from '@/lib/catalog';
import { launchOffer, offerText, planLabel, type PublicPlan } from '@/lib/plans';
import { getPlans } from '@/lib/server/plans';
import { GUIDE_URL } from '@/lib/support';

// Prices come from the database (plans_public), refreshed every 5 minutes: no price is written in the code.
export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const title = 'احلقلي للحلاقين · سيستم دور وكراسي وحسابات لمحلك';
  const description = 'نظّم دور محلك وحساباته، واستقبل حجوزات الزباين حسب الباقة المناسبة لمحلك.';
  return {
    title, description,
    openGraph: { title, description, url: '/barbers', siteName: 'احلقلي', locale: 'ar_EG', type: 'website', images: ['/brand/logo.png'] },
  };
}

const POINTS = [
  { icon: 'users', t: 'المحل مش هيتزحم على الفاضي', d: 'الزبون بيحجز من بيته وييجي على دوره، فالكنبة بتفضى والناس بترجع تاني.' },
  { icon: 'chair', t: 'كل كرسي قدامك', d: 'مين بيحلق، وفاضل قد إيه، ومين عليه الدور. بضغطة «خلص» الدور بيتحرك لوحده.' },
  { icon: 'cash', t: 'حساباتك من غير ورقة', d: 'إيراد اليوم، وكل صنايعي عمل كام ونسبته، وتبعت تقرير اليوم على واتساب بضغطة.' },
  { icon: 'gift', t: 'أكواد خصم لزباينك', d: 'اعمل كود بنسبة أو مبلغ، وحدد آخر ميعاد له وعدد مرات استخدامه.' },
  { icon: 'star', t: 'تقييمات حقيقية', d: 'محدش يقيّمك غير زبون حلق عندك فعلًا.' },
];

const internalOnly = (p: PublicPlan) => p.public_listing === false || p.key === 'system';

function PlanCard({ p }: { p: PublicPlan }) {
  const internal = internalOnly(p);
  const offer = launchOffer(p, 'ar-EG');
  const copy = internal ? PLAN_COPY.system : PLAN_COPY[p.key];
  return (
    <article className="plan">
      <span className="tier-no row" style={{ gap: 6 }}>{p.icon && <Icon name={p.icon} size={16} />}{planLabel(p)}</span>
      <h4 className="plan-name">{p.name}</h4>
      <span className="muted small">{internal ? 'سيستم داخلي لمحلك من غير ظهور أو حجوزات أونلاين.' : p.description || copy?.blurb || 'ظهور على احلقلي واستقبال الحجوزات حسب الباقة.'}</span>
      {p.month.list_egp ? <span className="small muted"><s className="num">{formatPlanEgp(p.month.list_egp)}</s> · خصم {(p.month.list_pct ?? 0).toLocaleString('ar-EG')}٪</span> : null}
      <div className="plan-price"><b className="num">{formatPlanEgp(p.month.egp)}</b><span>/ شهر</span></div>
      <span className="small plan-save">أو {formatPlanEgp(p.year.egp)} في السنة{p.year.egp === p.month.egp * 10 ? ' (شهرين ببلاش)' : ''}</span>
      {offer && <span className="pill ok" style={{ whiteSpace: 'normal' }}>{offer}</span>}
      <ul>
        <li><Icon name="users" size={16} />{internal ? 'مش بيظهر للزباين ولا بياخد حجوزات أونلاين' : p.monthly_tickets == null ? 'حجوزات من غير حد شهري' : `لحد ${p.monthly_tickets.toLocaleString('ar-EG')} فرد في الحجوزات شهريًا`}</li>
        {p.max_staff != null && <li><Icon name="check" size={16} />{p.max_staff.toLocaleString('ar-EG')} عامل</li>}
        {p.max_chairs != null && <li><Icon name="chair" size={16} />{p.max_chairs.toLocaleString('ar-EG')} كرسي</li>}
        {(copy?.extras ?? []).map(x => <li key={x}><Icon name="check" size={16} />{x}</li>)}
      </ul>
      <Link href="/barber" className="btn ghost">سجّل محلك</Link>
    </article>
  );
}

export default async function BarbersPage() {
  const plans = (await getPlans())?.filter(p => !p.signup_hidden && Number.isFinite(p.month?.egp) && Number.isFinite(p.year?.egp)) ?? [];
  const bookingPlans = plans.filter(p => !internalOnly(p));
  const systemPlans = plans.filter(internalOnly);
  const offer = offerText(plans, 'ar-EG');
  return (
    // Arabic-only SEO page (R3.5): stays RTL even when the visitor picked English
    <div className="lp signature" dir="rtl" lang="ar">
      <SeoHeader cta={{ href: '/barber', label: 'سجّل محلك' }} />
      <main id="main" tabIndex={-1}>
        <section className="lp-hero">
          <div className="lp-wrap" style={{ maxWidth: 760 }}>
            <div className="lp-hero-text">
              <h1>محلك منظّم، <em>والزباين جاية على دورها.</em></h1>
              <p>سيستم متكامل لإدارة محلك والدور والكراسي والحسابات، وإمكانية استقبال حجوزات الزباين حسب الباقة اللي تناسبك.</p>
              {offer && <p className="note ok" data-testid="offer"><Icon name="gift" size={22} /><span><b>{offer.title}</b><br /><span className="small">{offer.note}</span></span></p>}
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
            <p className="muted" style={{ marginTop: -12 }}>التطبيق مجاني للزباين. اختار باقة الظهور والحجز، أو سيستم إدارة داخلي فقط.</p>
            {!plans.length ? (
              <p className="note warn"><span>الأسعار مش متاحة دلوقتي. جرّب كمان شوية، أو كلّمنا على واتساب.</span></p>
            ) : (
              <>
                {!!bookingPlans.length && <section aria-label="باقات الظهور والحجز" style={{ marginTop: 24 }}>
                  <h3>باقات الظهور والحجز</h3>
                  <p className="muted small">محلك يظهر للزباين وتستقبل طلبات الحجز حسب حدود الباقة.</p>
                  <div className="plans">{bookingPlans.map(p => <PlanCard key={p.key} p={p} />)}</div>
                </section>}
                {!!systemPlans.length && <section aria-label="باقة الإدارة الداخلية" style={{ marginTop: 28 }}>
                  <h3>سيستم إدارة المحل فقط</h3>
                  <p className="muted small">بدون ظهور في تطبيق الزباين وبدون حجوزات أونلاين.</p>
                  <div className="plans">{systemPlans.map(p => <PlanCard key={p.key} p={p} />)}</div>
                </section>}
              </>
            )}
          </div>
        </section>
        <section className="lp-sec alt">
          <div className="lp-wrap" style={{ maxWidth: 760 }}>
            <h2 className="lp-h2">بتبدأ إزاي؟</h2>
            <ol className="lp-steps">
              <li><span className="lp-step-no">1</span><b>سجّل المحل</b><p>الاسم والمكان، واختار الباقة المناسبة.</p></li>
              <li><span className="lp-step-no">2</span><b>ضيف الصنايعية</b><p>ضيف فريقك حسب المزايا المتاحة في باقتك.</p></li>
              <li><span className="lp-step-no">3</span><b>ابدأ شغلك</b><p>نظّم محلك، ولو باقتك بتدعم الحجز الأونلاين شارك رابط المحل مع زباينك.</p></li>
            </ol>
            <div className="lp-cta"><Link href="/barber" className="btn lg">سجّل محلك دلوقتي</Link><a href={GUIDE_URL} target="_blank" rel="noopener" className="btn lg ghost">دليل الاستخدام بالصور (PDF)</a></div>
          </div>
        </section>
      </main>
      <SeoFooter />
    </div>
  );
}
