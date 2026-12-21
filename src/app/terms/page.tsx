import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import DocPage from '@/components/DocPage';
import SupportLinks from '@/components/SupportLinks';
import { formatPlanEgp } from '@/lib/catalog';
import { ticketsText } from '@/lib/plans';
import { getPlans } from '@/lib/server/plans';
import { isEhlaqlyIos } from '@/lib/ios-app';

export const metadata: Metadata = { title: 'شروط الاستخدام والاشتراك · احلقلي' };
// Prices come from the database (plans_public), refreshed every 5 minutes.
export const revalidate = 300;

export default async function TermsPage() {
  const ios = isEhlaqlyIos((await headers()).get('user-agent') ?? '');
  const plans = ios ? null : await getPlans();
  const intro = plans?.find((p) => p.month.intro_pct > 0)?.month.intro_pct ?? 0;
  return (
    <DocPage arabicOnly title="شروط الاستخدام والاشتراك">
      <p className="muted">آخر تحديث: ديسمبر 2026</p>

      <h2>احلقلي بيعمل إيه</h2>
      <p>احلقلي بيساعد الزبون يشوف الحلاقين القريبين ويحجز دوره، وبيساعد المحل يدير الدور والكراسي والحسابات. الخدمة نفسها (الحلاقة) بين الزبون والمحل.</p>
      <p>بيانات بعض الأماكن والصور والتقييمات بتظهر من Google Maps Platform، وبتخضع لـ<a href="https://cloud.google.com/maps-platform/terms" target="_blank" rel="noreferrer">شروط Google Maps Platform</a> و<a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">سياسة خصوصية Google</a>. الحجز بالدور من داخل احلقلي متاح للمحلات المنضمة والمفعّلة على المنصة.</p>

      <h2>للزبون</h2>
      <ul>
        <li>استخدام احلقلي ببلاش للزبون، ومفيش عربون.</li>
        <li>بتدفع للمحل بعد ما تخلص: كاش، أو تحويل على فودافون كاش أو إنستاباي بتوع المحل، أو فيزا لو المحل بيقبلها. الفلوس بتروح للمحل على طول، واحلقلي مش طرف في الدفع ده.</li>
        <li>الوقت والدور اللي بتشوفهم تقريبيين وبيتغيروا مع حركة المحل.</li>
        <li>لما دورك ييجي بتاخد مهلة توصل فيها. لو ماجيتش، بترجع آخر الدور مرة، والمرة التانية بيتسجل إنك ماجيتش والحجز بيتلغي. المحل كمان يقدر يسجّل إنك ماجيتش، والمحلات اللي بتحجز عندها بتشوف عدد المرات دي.</li>
        <li>التقييم مسموح بس بعد ما حلاقتك تخلص فعلًا.</li>
      </ul>

      {ios ? <p>لو بتستخدم حساب محل، الحدود والمزايا الحالية بتظهر في لوحة المحل.</p> : <>
      <h2>للمحل: الاشتراك</h2>
      <ul>
        <li>المحل بيدفع اشتراك لاحلقلي، على حسب عدد التذاكر في الشهر{plans
          ? <>: {plans.map((p) => `${p.name} بـ${formatPlanEgp(p.month.egp)} (${ticketsText(p, 'تذكرة')})`).join('، ')}.</>
          : <>. الأسعار الحالية في <Link href="/barbers#prices">صفحة الباقات</Link>.</>}</li>
        <li>السنوي بتمن 10 شهور لمدة 12 شهر، وحد التذاكر بيتجدد كل شهر.</li>
        <li>تقدر تشوف <Link href="/barbers#prices">أسعار الباقات بالجنيه المصري</Link>. مبلغ اشتراكك بيظهر قبل ما توافق وبيتسجل في الفاتورة.</li>
        <li>كل محل جديد معاه أول شهر ببلاش من يوم التفعيل{intro ? `، وأول شهر مدفوع ${intro === 50 ? 'بنص السعر الأصلي للباقة (قبل خصمها)' : `بخصم ${intro}% من السعر الأصلي للباقة`}` : ''}. تقدر تلغي قبل ما تدفع أي حاجة.</li>
        <li>مفيش تجديد تلقائي ولا خصم من غير ما تدفع بنفسك: بتجدد بتحويل جديد. بعد ما المدة المدفوعة تخلص، المحل بيفضل ظاهر 7 أيام مهلة، وبعدها بيختفي من البحث لحد ما تجدد.</li>
        <li>كل شخص في الدور بتذكرة واحدة (من الأبليكيشن أو الـ QR أو المحل)، والتذكرة بتتحسب حتى لو اتلغت أو صاحبها ماجاش. بننبهك عند 80% من الحد. لما توصل للحد، التذاكر الجديدة بتقف والأدوار الحالية بتكمل عادي. مش بنرقّي باقتك ولا بنخصم حاجة زيادة من غير موافقتك.</li>
        <li>المحل الجديد مش بيظهر للزباين غير بعد مراجعة فريق احلقلي.</li>
        <li>دفع الاشتراك بيتم بتحويل فودافون كاش أو إنستاباي، واحلقلي مش بيطلب ولا بيحفظ أي بيانات كارت.</li>
      </ul>
      </>}

      <h2>الشات والتقييمات</h2>
      <p>الشتيمة والتهديد والتحرش والمحتوى الوهمي ممنوع. تقدر تبلّغ عن الرسالة أو التقييم وتحظر الحساب من «الإبلاغ والحظر». الإدارة بتراجع البلاغات وبتخفي المحتوى المخالف.</p>

      <h2>الحساب</h2>
      <p>الزبون يقدر يمسح حسابه من صفحة <Link href="/delete-account">مسح الحساب</Link>. الحلاق أو صاحب المحل بيطلب المسح من نفس الصفحة، والحساب بيتمسح لوحده بعد 30 يوم، وتقدر تلغي الطلب قبلها. اقرا كمان <Link href="/privacy">سياسة الخصوصية</Link>.</p>

      <h2>الدعم</h2>
      <SupportLinks />
    </DocPage>
  );
}
