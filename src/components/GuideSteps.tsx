'use client';
import { useState } from 'react';
import { usePrefs } from '@/lib/prefs-context';

const customer = [
 ['حدد منطقتك أو استخدم موقعك','Choose your area or use your location.'],
 ['اختار محل وراجع الخدمات والأسعار المتاحة','Choose a shop and review available services and prices.'],
 ['اختار وقت الزيارة وراجع الطلب قبل التأكيد','Choose a visit time and review the request before confirming.'],
 ['تابع حالة الطلب من حجوزاتي','Track the request in My bookings.'],
] as const;
const barber = [
 ['راجع بيانات محلك وموقعه وساعات العمل','Review your shop details, location and opening hours.'],
 ['جهز الخدمات والأسعار المتاحة في باقتك','Set up the services and prices available with your plan.'],
 ['استخدم الأقسام المتاحة في باقتك من قائمة المزيد','Use the sections available with your plan from the More menu.'],
 ['راجع الاشتراك والإعدادات واطلب الدعم عند الحاجة','Review your subscription and settings and contact support when needed.'],
] as const;
export default function GuideSteps({ audience }: { audience: 'customer' | 'barber' }) {
 const { prefs } = usePrefs();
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
 </section>;
}
