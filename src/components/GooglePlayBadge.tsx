import { PLAY_URL } from '@/lib/support';

/**
 * Google's official «Get it on Google Play» badge, unchanged (files from Google's badge page, saved in
 * public/badges so no visitor data goes to Google before a click). The artwork carries its own clear space;
 * keep it at least 60px tall (about 40px of visible badge) and pair it with PLAY_TRADEMARK somewhere on the page.
 */
export default function GooglePlayBadge({ lang = 'ar', height = 60, testId, lp }: { lang?: 'ar' | 'en'; height?: number; testId?: string; lp?: string }) {
  const alt = lang === 'en' ? 'Get it on Google Play' : 'احصل عليه من Google Play';
  return <a href={PLAY_URL} target="_blank" rel="noopener noreferrer" className="play-badge" data-testid={testId} data-lp={lp} aria-label={alt}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={`/badges/google-play-${lang}.png`} alt={alt} width={Math.round(height * 646 / 250)} height={height} />
  </a>;
}

/** Google's required trademark line next to the badge. */
export const PLAY_TRADEMARK = ['Google Play والشعار بتاعه علامات تجارية مملوكة لشركة Google LLC.', 'Google Play and the Google Play logo are trademarks of Google LLC.'] as const;
