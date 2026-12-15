'use client';
import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useOptionalSession } from '@/lib/session';
import { useIosApp } from '@/lib/useNative';
import LogoMark from '@/components/Logo';
import { usePrefs } from '@/lib/prefs-context';
import { canSkipIntro } from './intro-state';
import './intro.css';

/** Replay the full opening scene on each fresh launch at the root. */
const SCENE_MS = 3100;
type Phase = 'in' | 'out' | 'gone';

export default function Intro() {
  const ios = useIosApp();
  const setIntroDone = useOptionalSession()?.setIntroDone;
  const { t } = usePrefs();
  const pathname = usePathname();
  // Keep the intro on the landing page so direct app links open immediately.
  const skip = pathname !== '/';
  // This root-layout component stays mounted during navigation. No persistent replay gate.
  const [phase, setPhase] = useState<Phase>(() => (skip ? 'gone' : 'in'));

  useEffect(() => { if (ios || skip) setPhase('gone'); }, [ios, skip]);
  useEffect(() => { if (phase === 'gone') setIntroDone?.(true); }, [phase, setIntroDone]);

  const finish = useCallback(() => {
    setPhase('out');
  }, []);

  useEffect(() => {
    if (phase !== 'in' || ios || skip) return;
    const timer = setTimeout(finish, SCENE_MS);
    return () => clearTimeout(timer);
  }, [phase, finish, ios, skip]);

  useEffect(() => {
    if (phase !== 'out') return;
    const timer = setTimeout(() => setPhase('gone'), 320);
    return () => clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === 'gone') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [phase]);

  if (ios || skip || phase === 'gone') return null;

  return (
    <div
      className={`intro ${phase}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('احلقلي')}
      onClick={phase === 'in' ? finish : undefined}
    >
      {canSkipIntro(phase) && <button type="button" className="btn ghost intro-skip" aria-label={t('تخطي المقدمة')}
        onClick={(event) => { event.stopPropagation(); finish(); }}>{t('تخطي')}</button>}
      <div className="intro-logo">
        <div className="intro-stage">
          <LogoMark size={190} className="intro-mark" />
          <span className="intro-pole" aria-hidden="true"><i /><b /><i /></span>
        </div>
        <span className="intro-name">{t('احلقلي')}</span>
      </div>
    </div>
  );
}
