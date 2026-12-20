'use client';

import { useState, type CSSProperties } from 'react';
import { usePrefs } from '@/lib/prefs-context';
import Icon from './Icon';

/** Keep the moving lens outside the tab order. The live tab list can vary by shop and permissions. */
export function useGlassNav(count: number, index: number) {
  const { prefs, t } = usePrefs();
  const [compact, setCompact] = useState(false);
  const enabled = prefs.style === 'glass';
  const label = compact ? t('كبّر القايمة') : t('صغّر القايمة');
  const style = enabled ? {
    '--tab-count': Math.max(1, count),
    '--tab-index': Math.max(0, index),
    '--lens-opacity': index < 0 ? 0 : 1,
  } as CSSProperties : undefined;
  const toggle = enabled && (
    <button type="button" className="glass-fold" onClick={() => setCompact((v) => !v)}
      aria-expanded={!compact} aria-label={label} title={label}>
      <Icon name="chevron" size={18} /><span>{label}</span>
    </button>
  );
  return { style, toggle, compact: enabled && compact };
}
