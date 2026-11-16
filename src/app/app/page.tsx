import type { Metadata } from 'next';
import Link from 'next/link';
import Icon from '@/components/Icon';

/** Download page for the Android app (the APK is served from /ehlaqly.apk). */
export const metadata: Metadata = {
  title: 'نزّل أبليكيشن احلقلي للأندرويد',
  description: 'نزّل أبليكيشن احلقلي على موبايلك الأندرويد: احجز دورك عند الحلاق، وتوصلك إشعارات لما المحل يرد ولما دورك يقرّب.',
};

const STEPS = [
  'دوس «نزّل الأبليكيشن» واستنى التحميل يخلص.',
  'افتح الملف من الإشعارات أو من «التنزيلات».',
  'لو ظهر «غير مسموح بالتثبيت من المصدر ده»: دوس «الإعدادات» ← فعّل «السماح من المصدر ده» ← ارجع.',
  'دوس «تثبيت» وبعدها «فتح».',
  'أول ما تدوس على الشاشة، وافق على الإشعارات عشان يوصلك رد المحل ودورك.',
];

export default function AppDownload() {
  return (
    <main className="dash-inner" style={{ maxWidth: 560, paddingBlock: 24, display: 'grid', gap: 16 }}>
      <Link href="/" className="logo" style={{ color: 'var(--accent)' }}>احلقلي</Link>
      <section className="card grid gap-3" style={{ justifyItems: 'center', textAlign: 'center', padding: 24 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={96} height={96} style={{ borderRadius: 22 }} />
        <h1 className="title big">أبليكيشن احلقلي</h1>
        <p className="muted" style={{ margin: 0 }}>احجز دورك عند الحلاق، أو اطلب حلاق للبيت، وتوصلك إشعارات لما المحل يرد ولما دورك يقرّب.</p>
        <a className="btn lg" href="/ehlaqly.apk" download="ehlaqly.apk"><Icon name="phone" size={22} />نزّل الأبليكيشن (أندرويد)</a>
        <span className="muted small">حجمه 1.3 ميجا · أندرويد 5 أو أحدث</span>
      </section>
      <section className="card grid gap-2">
        <h2 className="h3">تثبّته إزاي؟</h2>
        <ol className="grid gap-2" style={{ margin: 0, paddingInlineStart: 20 }}>
          {STEPS.map((s) => <li key={s}>{s}</li>)}
        </ol>
      </section>
      <p className="note"><Icon name="shield" size={18} /><span>الأبليكيشن رسمي من احلقلي، وأي تحديث بيوصله لوحده من غير ما تنزّله تاني. عندك آيفون؟ افتح الموقع من Safari ← مشاركة ← «إضافة إلى الشاشة الرئيسية».</span></p>
    </main>
  );
}
