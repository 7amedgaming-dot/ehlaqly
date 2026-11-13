const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const IconHome = () => (
  <svg viewBox="0 0 24 24" width="21" height="21" {...base} aria-hidden="true"><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /></svg>
);
export const IconTicket = () => (
  <svg viewBox="0 0 24 24" width="21" height="21" {...base} aria-hidden="true"><path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z" /><path d="M14 7v10" strokeDasharray="2 2" /></svg>
);
export const IconUser = () => (
  <svg viewBox="0 0 24 24" width="21" height="21" {...base} aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
);
export const IconBell = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" {...base} aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>
);
export const IconCheck = () => (
  <svg viewBox="0 0 24 24" width="36" height="36" {...base} strokeWidth={2.6} aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);
