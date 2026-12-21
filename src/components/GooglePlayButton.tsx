import { PLAY_URL } from '@/lib/support';

/** The four-part Google Play mark, drawn in one colour (currentColor) in shades so it takes احلقلي's colours. */
export function PlayLogo({ size = 22 }: { size?: number }) {
  return <svg viewBox="0 0 24 26" width={size} height={size * 26 / 24} fill="currentColor" aria-hidden="true" className="play-logo">
    <path d="M1 1.2 13.2 13 1 24.8c-.4-.3-.6-.8-.6-1.4V2.6c0-.6.2-1.1.6-1.4z" />
    <path d="M1 1.2c.5-.4 1.3-.5 2-.1l14.3 8.1-4.1 3.8z" opacity=".78" />
    <path d="M1 24.8 13.2 13l4.1 3.8L3 24.9c-.7.4-1.5.3-2-.1z" opacity=".6" />
    <path d="m17.3 9.2 4.6 2.6c1.2.7 1.2 1.7 0 2.4l-4.6 2.6-4.1-3.8z" opacity=".9" />
  </svg>;
}

/**
 * «Get it on Google Play» laid out like Google's well-known badge (mark + two lines) but in احلقلي's own
 * button colours and sizes (owner 2026-12-21). `className` carries the page's button classes.
 */
export default function GooglePlayButton({ lang = 'ar', className = 'btn lg', testId, lp }: { lang?: 'ar' | 'en'; className?: string; testId?: string; lp?: string }) {
  const top = lang === 'en' ? 'GET IT ON' : 'احصل عليه من';
  return <a href={PLAY_URL} target="_blank" rel="noopener noreferrer" className={`${className} play-btn`} data-testid={testId} data-lp={lp}
    aria-label={`${top} Google Play`}>
    <PlayLogo />
    <span className="play-txt" dir={lang === 'en' ? 'ltr' : 'rtl'}><small>{top}</small><b dir="ltr">Google Play</b></span>
  </a>;
}

/** Google's trademark line, shown on pages that name Google Play. */
export const PLAY_TRADEMARK = ['Google Play والشعار بتاعه علامات تجارية مملوكة لشركة Google LLC.', 'Google Play and the Google Play logo are trademarks of Google LLC.'] as const;
