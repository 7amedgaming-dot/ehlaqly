'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';

/** One stop of the tour; `tab` opens that part of the desk behind the card (skipped if this plan hides it). */
export type TourStep = { tab: string | null; icon: string; title: string; body: string };

export const TOUR_STEPS: TourStep[] = [
  { tab: 'dash', icon: 'home', title: 'الرئيسية', body: 'هنا أرقام النهارده واللي جاي، ولمسة واحدة لكل حاجة في المحل.' },
  { tab: 'requests', icon: 'bell', title: 'الطلبات', body: 'كل حجز جديد بيظهر هنا وبيرن على موبايلك. اقبل أو ارفض أو اقترح ميعاد تاني.' },
  { tab: 'queue', icon: 'chair', title: 'الدور', body: 'مين على الكرسي ومين مستني. ابدأ الزبون اللي بعده بلمسة.' },
  { tab: 'services', icon: 'scissors', title: 'الخدمات والأسعار', body: 'عدّل الأسعار والمدة، أو ضيف القايمة كلها مرة واحدة من ملف Excel.' },
  { tab: 'shop', icon: 'store', title: 'المحل', body: 'بيانات المحل، المواعيد والأجازات، الفريق والباقة. وتقدر تعيد الجولة دي من هنا في أي وقت.' },
];

const key = (shopId: string) => `ehlaqly:tour:v1:${shopId}`;
/** Seen (finished or skipped) on this device? */
export const tourSeen = (shopId: string) => { try { return !!localStorage.getItem(key(shopId)); } catch { return true; } };
const markSeen = (shopId: string) => { try { localStorage.setItem(key(shopId), new Date().toISOString()); } catch { /* private mode */ } };

/**
 * «جولة سريعة» (R9.17): a few cards that open each part of the desk. Shown once on a device the first
 * time the owner opens the desk; «تخطّي» ends it; «ابدأ الجولة» in «المحل» runs it again.
 */
export default function GuidedTour({ shopId, open, steps, onGo, onClose }: {
  shopId: string; open: boolean; steps: TourStep[]; onGo: (tab: string) => void; onClose: () => void;
}) {
  const t = useT();
  const [i, setI] = useState(0);
  useEffect(() => { if (open) setI(0); }, [open]);
  const step = steps[i];
  useEffect(() => { if (open && step?.tab) onGo(step.tab); }, [open, i]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !step) return null;
  const end = () => { markSeen(shopId); onClose(); };
  const last = i === steps.length - 1;
  return (
    <div className="tour-card card grid gap-2" role="dialog" aria-modal="false" aria-labelledby="tour-title">
      <div className="between">
        <span className="small muted num">{i + 1} / {steps.length}</span>
        <button type="button" className="link-btn small" onClick={end}>{t('تخطّي الجولة')}</button>
      </div>
      <b id="tour-title" className="row"><Icon name={step.icon} size={22} />{t(step.title)}</b>
      <span className="small">{t(step.body)}</span>
      <div className="row gap-2">
        {i > 0 && <button type="button" className="btn sm ghost" onClick={() => setI(i - 1)}>{t('رجوع')}</button>}
        <button type="button" className="btn sm" onClick={() => (last ? end() : setI(i + 1))}>{last ? t('تمام، خلصت') : t('التالي')}</button>
      </div>
    </div>
  );
}

/** Ehlaqly 2.0 decision 16: one short line the first time each section opens on this device; «فهمت» hides it for good. */
const HINTS: Record<string, string> = {
  ...Object.fromEntries(TOUR_STEPS.filter((s) => s.tab && s.tab !== 'dash').map((s) => [s.tab, s.body])),
  pos: 'سجّل البيع بالمبلغ بس، أو ضيف تفاصيل الفاتورة لو محتاجها.',
  accounts: 'فلوس المحل: ملخص اليوم، المصروفات، الخزنة والتقفيل.',
  customers: 'زباينك وزياراتهم وفلوسهم المتأخرة في مكان واحد.',
  products: 'المنتجات اللي بتبيعها ومخزونها. ضيف بالاسم والسعر وكمّل بعدين.',
  invoices: 'كل فواتير المحل. الفاتورة مبتتمسحش، بتتلغي بس.',
  report: 'أرقام المحل في أي فترة تختارها.',
};
const hintKey = (tab: string) => `ehlaqly:hint:v1:${tab}`;

export function FirstHint({ tab }: { tab: string }) {
  const t = useT();
  const [seen, setSeen] = useState(true);
  useEffect(() => { try { setSeen(!!localStorage.getItem(hintKey(tab))); } catch { setSeen(true); } }, [tab]);
  const body = HINTS[tab];
  if (seen || !body) return null;
  const close = () => { try { localStorage.setItem(hintKey(tab), '1'); } catch { /* private mode */ } setSeen(true); };
  return (
    <div className="first-hint card row" role="note">
      <Icon name="info" size={20} /><span className="small flex-1">{t(body)}</span>
      <button type="button" className="btn sm ghost" onClick={close}>{t('فهمت')}</button>
    </div>
  );
}
