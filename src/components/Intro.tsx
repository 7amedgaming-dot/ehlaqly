'use client';
import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useOptionalSession } from '@/lib/session';
import { useIosApp } from '@/lib/useNative';
import LogoMark from '@/components/Logo';
import { usePrefs } from '@/lib/prefs-context';
import { canSkipIntro, shouldPlayIntro } from './intro-state';
import './intro.css';

/** Keep the original opening animation on the first landing visit. */
const SEEN_KEY = 'ehlaqly:intro-seen';     // this app open
const SCENE_MS = 3100;
type Phase = 'in' | 'out' | 'gone';

const PLAYED_KEY = 'ehlaqly:intro-played'; // this device has seen the whole scene once

/** Plays once per app open (sessionStorage is fresh every time the app or tab is opened). */
function alreadySeen() {
  try { return sessionStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
}
/** After the first time on this device, the scene jumps to its end (no 3-second wait on every open). */
function playedBefore() {
  try { return localStorage.getItem(PLAYED_KEY) === '1'; } catch { return false; }
}

export default function Intro() {
  const ios = useIosApp();
  const setIntroDone = useOptionalSession()?.setIntroDone;
  const { prefs, t } = usePrefs();
  const pathname = usePathname();
  // Keep the intro on the landing page so direct app links open immediately.
  const skip = pathname !== '/';
  // Server and first client render agree; consult storage only after mounting.
  const [phase, setPhase] = useState<Phase>(() => (skip ? 'gone' : 'in'));

  useEffect(() => { if (ios || skip) setPhase('gone'); }, [ios, skip]);
  useEffect(() => { if (phase === 'gone') setIntroDone?.(true); }, [phase, setIntroDone]);

  const finish = useCallback(() => {
    try {
      localStorage.setItem(PLAYED_KEY, '1');
      sessionStorage.setItem(SEEN_KEY, '1');
    } catch { /* storage unavailable */ }
    setPhase('out');
  }, []);

  useEffect(() => {
    if (phase !== 'in' || ios || skip) return;
    if (alreadySeen()) { setPhase('gone'); return; }
    const reduce = prefs.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!shouldPlayIntro(playedBefore(), reduce)) { finish(); setPhase('gone'); return; }
    const timer = setTimeout(finish, SCENE_MS);
    return () => clearTimeout(timer);
  }, [phase, prefs.motion, finish, ios, skip]);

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
