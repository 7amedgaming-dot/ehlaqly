'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import LogoMark from '@/components/Logo';
import './intro.css';

/**
 * Opening scene, shown only the first time on a device, and never to someone already signed in:
 * 1. The barber pole turns in the middle of the screen.
 * 2. It shrinks into the chair's stem; the chair rises, the pin draws around it, the red dot pops.
 * 3. «احلقلي» writes itself under the logo.
 * 4. Everything slides up; one big button appears and the taglines take turns under the name.
 * Tapping anywhere jumps to the end. People who turn off motion see the end right away.
 */
const SEEN_KEY = 'ehlaqly:intro-seen';     // this visit (older builds)
const DONE_KEY = 'ehlaqly:intro-done';     // this device, for good
const SCENE_MS = 3100;
const TAGLINES = [
  'احجز دورك عند الحلاق من غير ما تستنى',
  'احجز دورك وإنت في البيت',
  'اعرف مين فاضي جنبك دلوقتي',
  'انزل على دورك، واقعد على الكرسي على طول',
];
type Phase = 'in' | 'up' | 'out' | 'gone';

function alreadySeen() {
  try {
    if (localStorage.getItem(DONE_KEY) === '1' || sessionStorage.getItem(SEEN_KEY) === '1') return true;
    return !!localStorage.getItem('ehlaqly-auth');   // a saved sign-in: straight in, no intro
  } catch { return false; }
}

export default function Intro() {
  const { s } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  // The shop-door QR page, the shop screen, admin and the legal pages open straight away.
  const skip = ['/q/', '/admin', '/tv/', '/privacy', '/terms', '/delete-account', '/area/', '/s/', '/b/', '/r/', '/barber', '/app', '/screen/'].some((p) => pathname.startsWith(p)) || s.me.role === 'admin';
  const [phase, setPhase] = useState<Phase>(() => (skip || alreadySeen() ? 'gone' : 'in'));
  const [skipped, setSkipped] = useState(false);
  const [line, setLine] = useState(0);
  const ctaRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (phase !== 'in') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setSkipped(true); setPhase('up'); return; }
    const t = setTimeout(() => setPhase('up'), SCENE_MS);
    return () => clearTimeout(t);
  }, [phase]);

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

  const close = useCallback((then?: string) => {
    try { sessionStorage.setItem(SEEN_KEY, '1'); localStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ }
    if (then) router.push(then);
    setPhase('out');
    setTimeout(() => setPhase('gone'), 320);
  }, [router]);

  if (phase === 'gone') return null;

  const isBarber = s.me.loggedIn && s.me.role === 'barber';
  const label = isBarber ? 'افتح لوحة المحل' : 'احجز دورك';
  // A visitor on the home page goes straight to sign-up; everyone else just continues where they are.
  const onCta = () => close(!s.me.loggedIn && pathname === '/' ? '/login?as=customer' : undefined);

  return (
    <div
      className={`intro ${phase}${skipped ? ' skip' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="احلقلي"
      onClick={() => { if (phase === 'in') { setSkipped(true); setPhase('up'); } }}
    >
      <div className="intro-logo">
        <div className="intro-stage">
          <LogoMark size={190} className="intro-mark" />
          <span className="intro-pole" aria-hidden="true"><i /><b /><i /></span>
        </div>
        <span className="intro-name">احلقلي</span>
      </div>
      <div className="intro-cta" aria-hidden={phase === 'in'}>
        <p className="intro-tag" key={line}>{TAGLINES[line]}</p>
        <button ref={ctaRef} className="btn xl" onClick={onCta} tabIndex={phase === 'in' ? -1 : 0}>{label}</button>
        {!s.me.loggedIn && (
          <Link href="/login?as=barber" className="btn xl ghost intro-shop" tabIndex={phase === 'in' ? -1 : 0}
            onClick={(e) => { e.preventDefault(); close('/login?as=barber'); }}>
            سجّل محلك
          </Link>
        )}
      </div>
    </div>
  );
}
