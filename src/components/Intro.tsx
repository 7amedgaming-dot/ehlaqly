'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import './intro.css';

/**
 * Opening screen, shown once each time the app is opened (not on every page change).
 * 1. The barber pole turns big in the middle of the screen and the name appears under it.
 * 2. Both slide up and one big button appears, with a small link for barbers under it.
 * Tapping anywhere skips straight to step 2. People who turn off motion see step 2 right away.
 */
const SEEN_KEY = 'ehlaqly:intro-seen';
type Phase = 'in' | 'up' | 'out' | 'gone';

function alreadySeen() {
  try { return sessionStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
}

export default function Intro() {
  const { s } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  // The QR page at the shop door and the admin page open straight away.
  const skip = pathname.startsWith('/q/') || pathname.startsWith('/admin');
  const [phase, setPhase] = useState<Phase>(() => (skip || alreadySeen() ? 'gone' : 'in'));
  const ctaRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (phase !== 'in') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => setPhase('up'), reduce ? 0 : 1500);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase === 'gone') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [phase]);

  useEffect(() => {
    if (phase === 'up') { const t = setTimeout(() => ctaRef.current?.focus({ preventScroll: true }), 450); return () => clearTimeout(t); }
  }, [phase]);

  const close = useCallback((then?: string) => {
    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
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
      className={`intro ${phase}`}
      role="dialog"
      aria-modal="true"
      aria-label="احلقلي"
      onClick={() => { if (phase === 'in') setPhase('up'); }}
    >
      <div className="intro-logo">
        <span className="intro-pole" aria-hidden="true"><i /><b /><i /></span>
        <span className="intro-name">احلقلي</span>
      </div>
      <div className="intro-cta" aria-hidden={phase === 'in'}>
        <p>دورك عند الحلاق من غير ما تستنى</p>
        <button ref={ctaRef} className="btn xl" onClick={onCta} tabIndex={phase === 'in' ? -1 : 0}>{label}</button>
        {!s.me.loggedIn && (
          <Link href="/login?as=barber" className="intro-link" tabIndex={phase === 'in' ? -1 : 0}
            onClick={(e) => { e.preventDefault(); close('/login?as=barber'); }}>
            أنا حلاق، عندي محل
          </Link>
        )}
      </div>
    </div>
  );
}
