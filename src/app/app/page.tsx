import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Icon from '@/components/Icon';
import HomeLogo from '@/components/HomeLogo';
import GooglePlayButton, { PLAY_LABEL, PLAY_TRADEMARK } from '@/components/GooglePlayButton';
import { SITE } from '@/lib/site';
import { CopyLinkButton, OpenMyDevice, PwaInstallButton } from './AppDownloadClient';
import * as S from './shots';
import './app-download.css';

/** Download page: one section per device (computer PWA, Android from Google Play or the APK at /ehlaqly.apk,
 *  iPhone via Safari). Arabic only, like the SEO pages. */
export const metadata: Metadata = {
  title: 'نزّل تطبيق احلقلي: كمبيوتر، أندرويد، آيفون',
  description: 'نزّل تطبيق احلقلي على الكمبيوتر أو الأندرويد أو الآيفون بخطوات سهلة بالصور: احجز دورك عند الحلاق وتوصلك إشعارات لما المحل يرد ولما دورك يقرّب.',
};

type Step = readonly [ReactNode, () => ReactNode];

const PC: Step[] = [
  ['افتح ehlaqly.com في Chrome أو Edge على الكمبيوتر.', S.PcOpen],
  ['دوس على علامة التثبيت (شاشة عليها سهم) في آخر شريط العنوان. مش لاقيها؟ افتح القايمة ⋮ واختار «تثبيت احلقلي».', S.PcInstallIcon],
  ['هتظهر رسالة «تثبيت التطبيق؟»: دوس «تثبيت».', S.PcConfirm],
  ['خلاص! احلقلي هيفتح في شباك لوحده، وهتلاقي أيقونته على سطح المكتب وفي قايمة «ابدأ».', S.PcDone],
];
const ANDROID: Step[] = [
  ['دوس «نزّل الأبليكيشن» اللي فوق، واستنى التحميل يخلص.', S.ApkDownload],
  ['افتح الملف ehlaqly.apk من الإشعارات أو من «التنزيلات».', S.ApkOpen],
  ['لو ظهر «غير مسموح بالتثبيت من المصدر ده»: دوس «الإعدادات»، وفعّل «السماح من المصدر ده»، وارجع.', S.ApkAllow],
  ['دوس «تثبيت» وبعدها «فتح».', S.ApkInstall],
  ['وافق على الإشعارات عشان يوصلك رد المحل ولما دورك يقرّب.', S.ApkNotify],
];
const IPHONE: Step[] = [
  ['افتح ehlaqly.com من Safari (مش Chrome ولا من جوه إنستجرام أو فيسبوك).', S.IosOpen],
  ['دوس على زرار المشاركة (مربع طالع منه سهم لفوق) تحت في الشاشة.', S.IosShare],
  ['انزل في القايمة واختار «إضافة إلى الشاشة الرئيسية».', S.IosSheet],
  ['دوس «إضافة» فوق في الركن.', S.IosAdd],
  ['خلاص! أيقونة احلقلي هتبقى على الشاشة الرئيسية زي أي تطبيق، افتحه منها على طول.', S.IosDone],
];

function Steps({ id, steps }: { id: string; steps: Step[] }) {
  return <ol id={id} className="dl-steps">
    {steps.map(([text, Shot], i) => <li key={i}><Shot /><p><b className="dl-num">{i + 1}</b>{text}</p></li>)}
  </ol>;
}

function Section({ id, icon, title, sub, children }: { id: string; icon: string; title: string; sub: string; children: ReactNode }) {
  return <details id={id} className="card dl-sec">
    <summary>
      <span className="dl-ic"><Icon name={icon} size={26} /></span>
      <span className="dl-head"><b>{title}<span className="dl-mine">ده جهازك</span></b><small>{sub}</small></span>
      <Icon name="chevron" size={20} />
    </summary>
    <div className="dl-body">{children}</div>
  </details>;
}

export default function AppDownload() {
  return (
    <main id="main" tabIndex={-1} dir="rtl" lang="ar" className="dash-inner dl-page">
      <OpenMyDevice />
      <HomeLogo />
      <section className="card dl-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={88} height={88} style={{ borderRadius: 20 }} />
        <h1 className="title big">نزّل تطبيق احلقلي</h1>
        <p className="muted" style={{ margin: 0 }}>احجز دورك عند الحلاق، وتوصلك إشعارات لما المحل يرد ولما دورك يقرّب. اختار جهازك وامشي ورا الخطوات.</p>
        <nav className="dl-chips" aria-label="اختار جهازك">
          <a href="#computer"><Icon name="monitor" size={18} />كمبيوتر</a>
          <a href="#android"><Icon name="phone" size={18} />أندرويد</a>
          <a href="#iphone"><Icon name="phone" size={18} />آيفون</a>
          <a href="#play"><Icon name="store" size={18} />Google Play</a>
        </nav>
      </section>

      <div className="dl-list">
        <Section id="computer" icon="monitor" title="على الكمبيوتر" sub="ويندوز أو ماك، من Chrome أو Edge">
          <PwaInstallButton stepsId="computer-steps"><Icon name="download" size={22} />ثبّت احلقلي على الكمبيوتر</PwaInstallButton>
          <span className="muted small">مجاني، من غير ملفات تنزّلها. لو الزرار مش شغال، امشي ورا الخطوات دي:</span>
          <Steps id="computer-steps" steps={PC} />
        </Section>

        <Section id="android" icon="phone" title="أندرويد" sub="من Google Play، أو ملف APK لأي موبايل أندرويد 5 أو أحدث">
          <GooglePlayButton label={PLAY_LABEL[0]} className="btn lg dl-big" testId="android-play" />
          <span className="muted small">الأسهل: نزّله من Google Play وهيتحدّث لوحده. مش عايز المتجر؟ نزّله ملف APK:</span>
          <a className="btn lg ghost dl-big" href="/ehlaqly.apk" download="ehlaqly.apk"><Icon name="download" size={22} />نزّل الأبليكيشن (APK)</a>
          <span className="muted small">حجمه 1.3 ميجا · رسمي من احلقلي، وأي تحديث بيوصله لوحده.</span>
          <Steps id="android-steps" steps={ANDROID} />
        </Section>

        <Section id="iphone" icon="phone" title="آيفون (من Safari)" sub="من غير App Store، بيضاف للشاشة الرئيسية">
          <CopyLinkButton url={SITE} done={<><Icon name="check" size={22} />اتنسخ، الصقه في Safari</>}><Icon name="share" size={22} />انسخ رابط احلقلي لـ Safari</CopyLinkButton>
          <span className="muted small">فاتح الصفحة دي من Safari؟ امشي ورا الخطوات على طول.</span>
          <Steps id="iphone-steps" steps={IPHONE} />
        </Section>

        <section id="play" className="card dl-sec dl-play">
          <div className="dl-row">
            <span className="dl-ic"><Icon name="store" size={26} /></span>
            <span className="dl-head"><b>Google Play</b><small>احلقلي متاح على Google Play لأي موبايل أندرويد.</small></span>
          </div>
          <GooglePlayButton label={PLAY_LABEL[0]} className="btn lg dl-big" testId="play-badge" />
          <span className="muted small">مجاني للزبون، وبيتحدّث لوحده من المتجر. ملف APK لسه موجود في قسم «أندرويد» اللي فوق لو محتاجه.</span>
        </section>
      </div>

      <p className="note"><Icon name="shield" size={18} /><span>كل الطرق دي رسمية من احلقلي ومجانية للزبون. محتاج مساعدة؟ كلّمنا من «الدعم والمساعدة» تحت في الصفحة الرئيسية.</span></p>
      <p className="muted small" style={{ textAlign: 'center' }}>{PLAY_TRADEMARK[0]}</p>
    </main>
  );
}
