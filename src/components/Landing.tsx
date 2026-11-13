'use client';
import Link from 'next/link';
import { useApp } from '@/lib/store';
import { shopStatus } from '@/lib/format';

const STEPS = [
  { t: 'اختار الحلاق', d: 'شوف الحلاقين اللي حواليك، وكل محل فيه كام كرسي فاضي، وهتستنى قد إيه.' },
  { t: 'احجز دورك', d: 'اختار الخدمة والحلاق اللي بتحبه، وخد رقم دورك وإنت قاعد في البيت.' },
  { t: 'اتحرك على الإشعار', d: 'هنبعتلك تتحرك امتى على حسب مشوارك، فتوصل وتقعد على الكرسي على طول.' },
];
const WHY = [
  { t: 'من غير انتظار', d: 'خلاص مفيش ساعة قاعد على الكنبة مستني دورك.' },
  { t: 'أسعار واضحة', d: 'كل خدمة بسعرها قبل ما تحجز، من غير مفاجآت.' },
  { t: 'تقييمات حقيقية', d: 'بس الناس اللي حلقت فعلًا هي اللي تقدر تقيّم.' },
  { t: 'ادفع زي ما تحب', d: 'كاش، أو محفظة، أو فودافون كاش، أو إنستاباي، أو كارت.' },
];
const FAQ = [
  { q: 'التسجيل محتاج إيه؟', a: 'اسمك ورقم موبايلك بس. من غير إيميل ولا باسورد.' },
  { q: 'لو اتأخرت على دوري؟', a: 'بتاخد مهلة لما دورك ييجي، ولو هتتأخر تقدر تأخّر نفسك دور واحد من الأبليكيشن. ولو المهلة عدّت، بترجع آخر الدور.' },
  { q: 'إيه هو العربون؟', a: 'مبلغ صغير (حوالي 10 جنيه) بيتخصم من حساب الحلاقة، وبيرجعلك لو لغيت قبل دورك بربع ساعة.' },
  { q: 'أنا حلاق، بكام الاشتراك؟', a: 'التسجيل ببلاش في الفترة الأولى، وتقدر تستخدم سيستم الكراسي والدور والحسابات كله.' },
];

export default function Landing() {
  const { s, now } = useApp();
  const live = s.shops.filter((x) => x.verified).map((x) => shopStatus(s, x, now));
  const freeChairs = live.reduce((a, x) => a + (x.cls === 'off' ? 0 : x.free), 0);
  const waits = live.filter((x) => isFinite(x.wait)).map((x) => Math.max(0, x.wait));
  const avg = waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : 0;

  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-wrap lp-top-in">
          <Link href="/" className="lp-logo"><span className="pole" aria-hidden="true" style={{ height: 30, width: 10 }} />احلقلي</Link>
          <nav className="row">
            <Link href="/login?as=barber" className="lp-link">للحلاقين</Link>
            <Link href="/login" className="btn sm">دخول</Link>
          </nav>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-wrap lp-hero-in">
          <div className="lp-hero-text">
            <h1>دورك عند الحلاق<br />وإنت في البيت</h1>
            <p>شوف مين فاضي حواليك، احجز دورك، وهنقولك تتحرك امتى. توصل تقعد على الكرسي على طول.</p>
            <div className="lp-cta">
              <Link href="/login?as=customer" className="btn lg">احجز دورك دلوقتي</Link>
              <Link href="/explore" className="btn lg ghost">شوف الحلاقين حواليك</Link>
            </div>
            <ul className="lp-live" aria-label="دلوقتي في المعادي">
              <li><b className="num">{live.length}</b><span>حلاق حواليك</span></li>
              <li><b className="num">{freeChairs}</b><span>كرسي فاضي دلوقتي</span></li>
              <li><b className="num">{avg} د</b><span>متوسط الانتظار</span></li>
            </ul>
          </div>
          <div className="lp-phone" aria-hidden="true">
            <div className="lp-ticket">
              <span className="eyebrow">دورك في صالون الأسطى</span>
              <span className="tk-num num">#67</span>
              <div className="tk-grid"><div><span>قدامك</span><b>1</b></div><div><span>فاضل</span><b>~ 12 د</b></div><div><span>الكرسي</span><b>9:40 م</b></div></div>
              <div className="note busy"><b>اتحرك دلوقتي!</b>&nbsp;المشوار 8 دقايق مشي.</div>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap">
          <h2 className="lp-h2">بيشتغل إزاي؟</h2>
          <ol className="lp-steps">
            {STEPS.map((x, i) => (
              <li key={x.t}><span className="lp-step-no num">{i + 1}</span><b>{x.t}</b><p>{x.d}</p></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lp-sec alt">
        <div className="lp-wrap">
          <h2 className="lp-h2">ليه احلقلي؟</h2>
          <div className="lp-why">
            {WHY.map((x) => <div key={x.t}><b>{x.t}</b><p>{x.d}</p></div>)}
          </div>
        </div>
      </section>

      <section className="lp-barber">
        <div className="lp-wrap lp-barber-in">
          <div>
            <h2 className="lp-h2" style={{ color: 'inherit' }}>عندك محل حلاقة؟</h2>
            <ul>
              <li>دور منظم، والزبون بييجي في معاده.</li>
              <li>زباين جديدة من المنطقة كلها.</li>
              <li>حسابات المحل ونسبة كل صنايعي من غير ورقة وقلم.</li>
              <li>بوستر QR على الباب، والزبون يدخل الدور بنفسه.</li>
            </ul>
          </div>
          <Link href="/login?as=barber" className="btn lg light">سجّل محلك ببلاش</Link>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap lp-faq">
          <h2 className="lp-h2">أسئلة بتتسأل كتير</h2>
          {FAQ.map((x) => (
            <details key={x.q}>
              <summary>{x.q}</summary>
              <p>{x.a}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-wrap between flex-wrap">
          <span className="lp-logo small-logo"><span className="pole" aria-hidden="true" style={{ height: 22, width: 8 }} />احلقلي</span>
          <span className="muted small">نسخة تجريبية · البيانات والمحلات تجريبية</span>
        </div>
      </footer>
    </div>
  );
}
