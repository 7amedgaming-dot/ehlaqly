'use client';
// Admin 4.0 (4.1ب): what each number on the home page counts. Keep it in step with admin_stats, admin_activity,
// admin_site_visits, admin_install_counts, admin_books and admin_sales_stats.
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';

type Row = [name: string, means: string];
const ALL: Row[] = [
  ['حساب فتح احلقلي', 'زباين وحلاقين استخدموا احلقلي وهما داخلين بحسابهم، في آخر يوم من الفترة.'],
  ['محل مفتوح دلوقتي', 'محلات ظاهرة للزباين وفاتحة في اللحظة دي.'],
  ['جهاز زار الموقع', 'كل جهاز مرة واحدة في اليوم، من غير اسم أو رقم.'],
  ['ضغطة تحميل للتطبيق', 'ضغط على Google Play أو ملف APK من الموقع.'],
  ['زباين جدد', 'حسابات زباين اتعملت في الفترة.'],
  ['الحجوزات', 'طلبات من التطبيق اتعملت في الفترة. كل شخص في الحجز بيتحسب لوحده.'],
  ['حلاقة خلصت', 'أدوار اتعملت في الفترة وخلصت، من التطبيق أو من المحل.'],
  ['نسبة الغياب', 'اللي ما جوش من كل اللي خلصوا واللي ما جوش.'],
  ['محل جديد', 'محلات سجّلت في الفترة، حتى لو لسه ما اتفعّلتش.'],
  ['محلات ظاهرة للزباين', 'محلات متفعّلة وفي تجربة أو اشتراك أو سماح.'],
  ['محل مستني التفعيل', 'محلات سجّلت ولسه ما اتفعّلتش.'],
  ['في الفترة المجانية', 'محلات تجربتها لسه ما خلصتش.'],
  ['محل دافع', 'اشتراك شغال ومدته لسه ما خلصتش.'],
  ['دفعة مستنية تأكيد', 'فواتير اتبعت إثبات تحويلها ولسه ما اتأكدتش.'],
  ['جنيه اشتراكات الشهر ده', 'فواتير اتأكد دفعها من أول الشهر، مهما كانت الفترة.'],
];
const BOOKS: Row[] = [
  ['جنيه نتيجة التشغيل في الفترة', 'من «السيستم»: المحصّل والدخل التاني، ناقص المرتجعات والمصروفات ورسوم التحويل. محلات الاختبار داخلة فيه.'],
  ['جنيه مصروف إعلانات', 'المصروفات اللي اتسجلت في «السيستم» تحت فئة الإعلانات.'],
];
const SALES: Row[] = [['محل سجّل آخر 30 يوم', 'من أرقام السيلز، من غير الفروع. ثابت على 30 يوم مهما كانت الفترة.']];

export default function AdminNumberSources({ canBooks, canSales }: { canBooks: boolean; canSales: boolean }) {
  const t = useT();
  return (
    <details className="card grid gap-2">
      <summary className="row" style={{ cursor: 'pointer', minHeight: 44 }}><Icon name="info" size={20} /><b>{t('الأرقام دي بتحسب إيه؟')}</b></summary>
      <small className="muted">{t('الأيام بتوقيت القاهرة. حسابات ومحلات الاختبار مش محسوبة، إلا لو مكتوب غير كده.')}</small>
      <dl className="grid gap-2" style={{ margin: 0 }}>
        {[...ALL, ...(canBooks ? BOOKS : []), ...(canSales ? SALES : [])].map(([name, means]) => (
          <div key={name}><dt><b>{t(name)}</b></dt><dd className="small muted" style={{ margin: 0 }}>{t(means)}</dd></div>
        ))}
      </dl>
    </details>
  );
}
