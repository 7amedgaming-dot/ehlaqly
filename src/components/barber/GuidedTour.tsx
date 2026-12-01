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
