'use client';
import { useEffect, useRef, useState } from 'react';
import type { LiveArea } from '@/lib/area-pages';
import { GPS_MESSAGE, type GpsFail } from '@/lib/location';
import { locationDevice, nativeLocation, type LocationDevice, type LocationStatus } from '@/lib/location-status';
import { useT } from '@/lib/prefs-context';
import Icon from './Icon';
import AreaPicker, { useLiveAreas } from './AreaPicker';
import './location-sheet.css';

export type LocationStep = 'permission' | 'gps' | 'locating' | 'success' | 'weak' | 'area';

const TITLE: Record<LocationStep, string> = {
  permission: 'حلاقك أقرب ليك',
  gps: 'موقعك مقفول!',
  locating: 'بنحدد مكانك...',
  success: 'حلاقك بقى أقرب ليك!',
  weak: 'مش قادرين نحدد مكانك',
  area: 'اختار منطقتك',
};
const TEXT: Record<LocationStep, string> = {
  permission: 'فعّل صلاحية الموقع عشان نعرضلك أقرب محلات الحلاقة والمواعيد المتاحة حواليك.',
  gps: 'شغّل الموقع من موبايلك عشان نقدر نحدد مكانك ونعرضلك أقرب الحلاقين بدقة.',
  locating: 'ثواني وهنعرضلك أقرب الحلاقين حواليك.',
  success: 'رتّبنالك المحلات من الأقرب للأبعد.',
  weak: '',
  area: 'هنرتّبلك المحلات من المنطقة دي، والمسافات هتبقى تقريبية.',
};
/** Where the switch is, for a page or an old app build that can't open the settings itself. */
const PERMISSION_HELP: Record<LocationDevice, string> = {
  'android-app': 'افتح إعدادات الموبايل، وبعدها «التطبيقات»، وبعدها «احلقلي»، وبعدها «الأذونات»، واسمح بـ«الموقع».',
  android: 'دوس على العلامة اللي جنب عنوان الصفحة فوق، وبعدها «الأذونات»، واسمح بـ«الموقع».',
  ios: 'افتح إعدادات الآيفون، وبعدها «الخصوصية والأمان»، وبعدها «خدمات الموقع». شغّلها، واسمح للمتصفح «أثناء الاستخدام».',
  desktop: 'دوس على العلامة اللي جنب عنوان الصفحة فوق، واسمح بـ«الموقع».',
};
const GPS_HELP: Record<LocationDevice, string> = {
  'android-app': 'اسحب الشاشة من فوق لتحت ودوس على علامة «الموقع»، وارجع هنا.',
  android: 'اسحب الشاشة من فوق لتحت ودوس على علامة «الموقع»، وارجع هنا.',
  ios: 'افتح إعدادات الآيفون، وبعدها «الخصوصية والأمان»، وشغّل «خدمات الموقع»، وارجع هنا.',
  desktop: 'شغّل خدمة الموقع من إعدادات الجهاز، وارجع هنا.',
};

/** One picture for all the steps; `data-step` moves it from one to the next (location-sheet.css). */
function Scene({ step }: { step: LocationStep }) {
  return (
    <div className="loc-scene" data-step={step} aria-hidden="true">
      <i className="loc-ring" /><i className="loc-ring" /><i className="loc-ring" />
      <i className="loc-sweep" />
      <span className="loc-shop"><Icon name="scissors" size={15} /></span>
      <span className="loc-shop"><Icon name="razor" size={15} /></span>
      <span className="loc-shop"><Icon name="chair" size={15} /></span>
      <span className="loc-orb">
        <svg viewBox="0 0 48 48" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
          <g className="loc-pin"><path d="M24 42S10 29.6 10 20a14 14 0 0 1 28 0c0 9.6-14 22-14 22z" /><circle cx="24" cy="20" r="5" /></g>
          <path className="loc-slash" pathLength={1} d="M8 8 40 40" />
          <path className="loc-check" pathLength={1} d="m13 25 8 8 15-17" />
        </svg>
      </span>
    </div>
  );
}

export default function LocationSheet({ step, busy, failure, selected, onFind, onManual, onArea, onClose }: {
  step: LocationStep;
  /** waiting for the system question or a reading */
  busy: boolean;
  failure: { reason: GpsFail; status: LocationStatus } | null;
  selected?: string;
  onFind: () => void;
  onManual: () => void;
  onArea: (area: LiveArea) => void;
  onClose: () => void;
}) {
  const t = useT();
  const box = useRef<HTMLElement>(null);
  const [gov, setGov] = useState('');
  const areas = useLiveAreas(step === 'area');
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (step !== 'locating') return;
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, [step]);
  // the pressed button is gone with its step: keep the keyboard and the screen reader in the sheet
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, [step]);

  const native = nativeLocation();
  const refused = step === 'permission' && !!failure && failure.status.permission !== 'prompt';
  const open = (settings: 'openAppSettings' | 'openLocationSettings') => {
    if (native) void native[settings]().catch(() => undefined); else onFind();
  };
  const help = !failure || native ? null
    : refused ? PERMISSION_HELP[locationDevice()] : step === 'gps' ? GPS_HELP[locationDevice()] : null;
  const text = step !== 'weak' ? TEXT[step]
    : !navigator.onLine ? 'مفيش إنترنت دلوقتي، وده بيصعّب تحديد المكان. اتأكد من النت وجرّب تاني، أو اختار منطقتك.'
      : GPS_MESSAGE[failure?.reason ?? 'unavailable'];

  return (
    <div className="sheet-back loc-back" onClick={onClose}>
      <section ref={box} tabIndex={-1} className="sheet loc-sheet" role="dialog" aria-modal="true" aria-labelledby="loc-sheet-title" aria-describedby="loc-sheet-text"
        data-step={step} onClick={(e) => e.stopPropagation()}>
        <i className="loc-grab" aria-hidden="true" />
        {step !== 'area' && <Scene step={step} />}
        <div key={step} className="loc-body">
          <div role="status" className="grid gap-1.5">
            <h2 id="loc-sheet-title" className="loc-title">{t(TITLE[step])}</h2>
            <p id="loc-sheet-text" className="muted">{t(text)}</p>
          </div>
          {help && <p className="note small loc-help"><Icon name="info" size={18} /><span>{t(help)}</span></p>}
          {step === 'permission' && failure?.status.permission === 'prompt' && <p className="note small" role="status"><span>{t('لسه محتاجين إذنك. دوس على الزرار واختار «سماح».')}</span></p>}
          {step === 'locating' && slow && <p className="note small" role="status"><span>{t('الإشارة ضعيفة شوية. لو إنت جوّه مبنى، قرّب من الشباك.')}</span></p>}

          {step === 'permission' && (refused && native
            ? <button type="button" className="btn lg" onClick={() => open('openAppSettings')}><Icon name="gear" size={20} />{t('افتح إعدادات التطبيق')}</button>
            : <button type="button" className="btn lg" aria-busy={busy} disabled={busy} onClick={onFind}><Icon name="pin" size={20} />{t(refused ? 'فعّلتها، جرّب تاني' : 'تفعيل صلاحية الموقع')}</button>)}
          {step === 'gps' && <button type="button" className="btn lg" aria-busy={busy} disabled={busy} onClick={() => open('openLocationSettings')}><Icon name="pin" size={20} />{t('تشغيل الموقع')}</button>}
          {step === 'weak' && failure?.reason !== 'unsupported' && <button type="button" className="btn lg" onClick={onFind}><Icon name="pin" size={20} />{t('جرّب تاني')}</button>}
          {step === 'area' && <AreaPicker areas={areas} gov={gov} setGov={setGov} selected={selected} onPick={onArea} />}
          {(step === 'permission' || step === 'gps' || step === 'weak' || slow) && <button type="button" className="btn ghost lg" onClick={onManual}>{t('اختيار المنطقة يدويًا')}</button>}
          {step !== 'success' && step !== 'locating' && <button type="button" className="loc-later" data-close onClick={onClose}>{t('مش دلوقتي')}</button>}
        </div>
      </section>
    </div>
  );
}
