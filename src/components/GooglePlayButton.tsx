import Icon from '@/components/Icon';
import { PLAY_URL } from '@/lib/support';

/**
 * «نزّل من Google Play» in احلقلي's own button style (owner 2026-12-21: same size, look and line icon as the
 * other buttons, in place of «حمّل التطبيق»). Pass the page's button classes; pair it with PLAY_TRADEMARK.
 */
export default function GooglePlayButton({ label, className = 'btn lg', testId, lp }: { label: string; className?: string; testId?: string; lp?: string }) {
  return <a href={PLAY_URL} target="_blank" rel="noopener noreferrer" className={className} data-testid={testId} data-lp={lp}>
    <Icon name="googleplay" size={20} />{label}
  </a>;
}

/** The label in each language. */
export const PLAY_LABEL = ['نزّل من Google Play', 'Get it on Google Play'] as const;

/** Google's trademark line, shown on pages that name Google Play. */
export const PLAY_TRADEMARK = ['Google Play والشعار بتاعه علامات تجارية مملوكة لشركة Google LLC.', 'Google Play and the Google Play logo are trademarks of Google LLC.'] as const;
