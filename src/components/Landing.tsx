'use client';
import Link from 'next/link';
import { useApp } from '@/lib/store';
import { shopStatus } from '@/lib/format';
import Icon from '@/components/Icon';

const STEPS = [
  { t: 'شوف مين فاضي', d: 'الحلاقين اللي جنبك، وكل محل فيه كام كرسي فاضي، وهتستنى قد إيه.' },
  { t: 'احجز من مكانك', d: 'اختار الخدمة، وخد رقم دورك وإنت لسه في البيت أو في الشغل.' },
  { t: 'انزل في معادك', d: 'هنبعتلك امتى تتحرك على حسب المشوار، توصل تقعد على الكرسي على طول.' },
];
const WHY = [
  { icon: 'clock', t: 'وقتك مش هيضيع', d: 'مفيش قعدة ساعة على الكنبة مستني دورك.' },
  { icon: 'cash', t: 'السعر قدامك', d: 'كل خدمة مكتوب سعرها قبل ما تحجز.' },
  { icon: 'star', t: 'آراء ناس حلقت فعلًا', d: 'التقييم بييجي بس من زبون خلص حلاقته.' },
  { icon: 'wallet', t: 'ادفع زي ما تحب', d: 'كاش، فودافون كاش، إنستاباي، أو كارت.' },
];
const FAQ = [
  { q: 'التسجيل محتاج إيه؟', a: 'اسمك ورقم موبايلك بس.' },
  { q: 'الحجز بفلوس؟', a: 'لا، الحجز ببلاش. بتدفع للحلاق بعد ما تخلص.' },
  { q: 'لو اتأخرت؟', a: 'بتاخد مهلة لما دورك ييجي. ولو عارف إنك هتتأخر، تقدر تأخّر نفسك دور من الأبليكيشن.' },
  { q: 'ينفع أحجز لأكتر من فرد؟', a: 'أيوه، لحد 5 أفراد، وكل واحد بياخد رقم دوره وخدماته.' },
  { q: 'أنا حلاق، بكام الاشتراك؟', a: 'التسجيل ببلاش في الأول، وبتاخد سيستم الكراسي والدور والحسابات كله.' },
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
          <Link href="/" className="lp-logo"><span className="pole" aria-hidden="true" style={{ height: 28, width: 9 }} />احلقلي</Link>
          <nav className="row">
            <Link href="/login?as=barber" className="lp-link">للحلاقين</Link>
            <Link href="/login" className="btn sm">دخول</Link>
          </nav>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-wrap lp-hero-in">
          <div className="lp-hero-text">
            <h1>احجز دورك عند الحلاق، <em>وانزل على معادك.</em></h1>
            <p>بدل ما تستنى في المحل، شوف مين فاضي جنبك واحجز من موبايلك. هنقولك امتى تتحرك.</p>
            <div className="lp-cta">
              <Link href="/login?as=customer" className="btn lg">احجز دورك</Link>
              <Link href="/explore" className="btn lg ghost">شوف الحلاقين القريبين</Link>
            </div>
            <ul className="lp-live" aria-label="دلوقتي في المعادي">
              <li><b className="num">{live.length}</b><span>محل حواليك</span></li>
              <li><b className="num">{freeChairs}</b><span>كرسي فاضي دلوقتي</span></li>
              <li><b className="num">{avg} دقيقة</b><span>متوسط الانتظار</span></li>
            </ul>
          </div>
          <div className="lp-phone" aria-hidden="true">
            <div className="lp-ticket">
              <span className="eyebrow">دورك في صالون الأسطى</span>
              <span className="tk-num num">#67</span>
              <div className="tk-grid"><div><span>قدامك</span><b>1</b></div><div><span>فاضل</span><b>12 د</b></div><div><span>الكرسي</span><b>9:40</b></div></div>
              <div className="note busy"><Icon name="bell" size={18} /><span><b>اتحرك دلوقتي.</b> المشوار 8 دقايق مشي.</span></div>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-sec alt">
        <div className="lp-wrap">
          <h2 className="lp-h2">بيشتغل إزاي؟</h2>
          <ol className="lp-steps">
            {STEPS.map((x, i) => (
              <li key={x.t}><span className="lp-step-no num">{i + 1}</span><b>{x.t}</b><p>{x.d}</p></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap">
          <div className="lp-why">
            {WHY.map((x) => <div key={x.t}><Icon name={x.icon} size={26} /><b>{x.t}</b><p>{x.d}</p></div>)}
          </div>
        </div>
      </section>

      <section className="lp-barber">
        <div className="lp-wrap lp-barber-in">
          <div>
            <h2 className="lp-h2" style={{ color: 'inherit' }}>عندك محل حلاقة؟</h2>
            <ul>
              <li><Icon name="check" size={20} />الدور منظم، والزبون بييجي في معاده.</li>
              <li><Icon name="check" size={20} />زباين جديدة من المنطقة.</li>
              <li><Icon name="check" size={20} />حسابات المحل ونسبة كل صنايعي من غير ورقة وقلم.</li>
              <li><Icon name="check" size={20} />بوستر QR على الباب، والزبون يدخل الدور بنفسه.</li>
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
          <span className="muted small">نسخة تجريبية · المحلات والبيانات للتجربة</span>
        </div>
      </footer>
    </div>
  );
}
