'use client';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { usePrefs } from '@/lib/prefs-context';
import { GUIDE_URL } from '@/lib/support';
import { useIosApp } from '@/lib/useNative';

const customer = [
 ['حدد منطقتك أو استخدم موقعك','Choose your area or use your location.'],
 ['اختار محل وراجع الخدمات والأسعار المتاحة','Choose a shop and review available services and prices.'],
 ['اختار أقرب دور أو ميعاد، وراجع الطلب قبل التأكيد','Take the next turn or pick a time, and review the request before confirming.'],
 ['المحل بيرد خلال 10 دقايق. تابع الحالة من حجوزاتي','The shop answers within 10 minutes. Track it in My bookings.'],
 ['بعد القبول كلّم الحلاق من الشات، وقوله إنك في الطريق','Once accepted, chat with the barber and say you are on your way.'],
] as const;
const barber = [
 ['راجع بيانات محلك وموقعه وساعات العمل','Review your shop details, location and opening hours.'],
 ['جهز الخدمات والأسعار المتاحة في باقتك','Set up the services and prices available with your plan.'],
 ['رد على كل طلب خلال 10 دقايق: اقبل أو ارفض أو اقترح ميعاد','Answer every request within 10 minutes: accept, reject or suggest another time.'],
 ['استخدم الأقسام المتاحة في باقتك من قائمة المزيد','Use the sections available with your plan from the More menu.'],
 ['راجع الاشتراك والإعدادات واطلب الدعم عند الحاجة','Review your subscription and settings and contact support when needed.'],
] as const;
export default function GuideSteps({ audience }: { audience: 'customer' | 'barber' }) {
 const { prefs } = usePrefs();
 const ios = useIosApp();   // null until known: the guide names prices, which the iPhone app never shows
 const en = prefs.lang === 'en';
 const items = audience === 'customer' ? customer : barber;
 const [step, setStep] = useState(0);
 return <section className="card grid gap-2">
   <h3 className="h3">{en ? 'Step-by-step guide' : 'دليل خطوة بخطوة'}</h3>
   <p className="small muted" aria-live="polite">{step + 1} / {items.length}</p>
   <p aria-live="polite">{items[step][en ? 1 : 0]}</p>
   <div className="row flex-wrap">
     <button type="button" className="btn sm ghost" disabled={step === 0} onClick={() => setStep(s => Math.max(0,s-1))}>{en ? 'Previous' : 'السابق'}</button>
     <button type="button" className="btn sm ghost" onClick={() => setStep(s => (s+1)%items.length)}>{step === items.length-1 ? (en ? 'Restart' : 'ابدأ من جديد') : (en ? 'Next' : 'التالي')}</button>
   </div>
   {ios === false && <a className="btn sm ghost" href={GUIDE_URL} target="_blank" rel="noopener"><Icon name="external" size={18} />{en ? 'Full guide with pictures (Arabic PDF)' : 'الدليل الكامل بالصور (PDF)'}</a>}
 </section>;
}
