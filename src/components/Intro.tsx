'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useOptionalSession } from '@/lib/session';
import { useIosApp } from '@/lib/useNative';
import LogoMark from '@/components/Logo';
import { useT, usePrefs } from '@/components/PrefsProvider';
import { nativeApp } from '@/lib/native';
import { canSkipIntro, introEndsOnLanding } from './intro-state';
import './intro.css';

/**
 * Opening scene on "/".
 * - Website: plays once per device, then fades into the landing page (which has the booking and sign-in
 *   buttons). Later opens go straight to the landing page.
 * - Android app: the whole scene the first time, then straight to its end (logo, taglines and buttons) on
 *   later opens, so nobody waits 3 seconds every time.
 * Someone already signed in sees the scene and goes straight on to their page, without the buttons:
 * 1. The barber pole turns in the middle of the screen.
 * 2. It shrinks into the chair's stem; the chair rises, the pin draws around it, the red dot pops.
 * 3. «احلقلي» writes itself under the logo.
 * 4. Everything slides up; one big button appears and the taglines take turns under the name.
 * Tapping anywhere jumps to the end. People who turn off motion see the end right away.
 */
const SEEN_KEY = 'ehlaqly:intro-seen';     // this app open
const SCENE_MS = 3100;
const TAGLINES = [
  'احجز دورك عند الحلاق من غير ما تستنى',
  'احجز دورك وإنت في البيت',
  'اعرف مين فاضي جنبك دلوقتي',
  'انزل على دورك، واقعد على الكرسي على طول',
];
type Phase = 'in' | 'up' | 'out' | 'gone';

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
  const me = useOptionalSession()?.me;
  const ios = useIosApp();
  const { prefs, t } = usePrefs();
  const pathname = usePathname();
  const router = useRouter();
  // Keep the intro on the landing page so direct app links open immediately.
  const skip = pathname !== '/';
  const [phase, setPhase] = useState<Phase>(() => (skip || alreadySeen() ? 'gone' : 'in'));
  const [skipped, setSkipped] = useState(false);
  const [line, setLine] = useState(0);
  const ctaRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (ios || skip) setPhase('gone'); }, [ios, skip]);

  const close = useCallback((then?: string) => {
    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
    if (then) router.push(then);
    setPhase('out');
    setTimeout(() => setPhase('gone'), 320);
  }, [router]);

  /** End of the scene: the landing page on the website, the buttons in the Android app. */
  const finish = useCallback(() => {
    try { localStorage.setItem(PLAYED_KEY, '1'); } catch { /* ignore */ }
    if (introEndsOnLanding(nativeApp())) close();
    else setPhase('up');
  }, [close]);

  const skipScene = () => {
    if (!canSkipIntro(phase)) return;
    setSkipped(true);
    finish();
  };

  useEffect(() => {
    if (phase !== 'in') return;
    // website, seen before on this device: straight to the landing page, no scene
    if (introEndsOnLanding(nativeApp()) && playedBefore()) {
      try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
      setPhase('gone');
      return;
    }
    const reduce = prefs.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || playedBefore()) { setSkipped(true); finish(); return; }
    const t = setTimeout(finish, SCENE_MS);
    return () => clearTimeout(t);
  }, [phase, prefs.motion, finish]);

  useEffect(() => {
    if (phase === 'gone') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'up') return;
    const f = setTimeout(() => ctaRef.current?.focus({ preventScroll: true }), 450);
    const i = setInterval(() => setLine((n) => (n + 1) % TAGLINES.length), 2800);
    return () => { clearTimeout(f); clearInterval(i); };
  }, [phase]);

  // Signed in: no buttons needed, the scene ends and their page shows.
  useEffect(() => { if (phase === 'up' && me?.loggedIn) close(); }, [phase, me?.loggedIn, close]);

  if (!me || ios || skip || phase === 'gone') return null;

  const isBarber = me.loggedIn && me.role === 'barber';
  const label = isBarber ? 'افتح لوحة المحل' : 'احجز دورك';
  const onCta = () => close(!me.loggedIn ? '/explore' : undefined);

  return (
    <div
      className={`intro ${phase}${skipped ? ' skip' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('احلقلي')}
      onClick={skipScene}
    >
      {canSkipIntro(phase) && <button type="button" className="btn ghost intro-skip" aria-label={t('تخطي المقدمة')}
        onClick={(event) => { event.stopPropagation(); skipScene(); }}>{t('تخطي')}</button>}
      <div className="intro-logo">
        <div className="intro-stage">
          <LogoMark size={190} className="intro-mark" />
          <span className="intro-pole" aria-hidden="true"><i /><b /><i /></span>
        </div>
        <span className="intro-name">{t('احلقلي')}</span>
      </div>
      <div className="intro-cta" aria-hidden={phase === 'in'}>
        <p className="intro-tag" key={line}>{TAGLINES[line]}</p>
        <button ref={ctaRef} className="btn xl" onClick={onCta} tabIndex={phase === 'in' ? -1 : 0}>{label}</button>
        {!me.loggedIn && (
          <Link href="/login?as=barber" className="btn xl ghost intro-shop" tabIndex={phase === 'in' ? -1 : 0}
            onClick={(e) => { e.preventDefault(); close('/login?as=barber'); }}>
            {t('سجّل محلك')}
          </Link>
        )}
      </div>
    </div>
  );
}
