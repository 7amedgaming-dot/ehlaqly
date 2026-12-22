import { appFont } from './font';
import { PrefsProvider } from '@/components/PrefsProvider';
import { DEFAULT_PREFS, PREFS_BOOT } from '@/lib/prefs';
import NotFound from './not-found';
import './globals.css';
import './liquid-glass.css';
import './glass-ui.css';

/** Drawn without layout.tsx, so the look, dark mode and language are set up here again. */
export default function GlobalNotFound() {
  return (
    <html lang="ar" dir="rtl" data-theme="light" data-style={DEFAULT_PREFS.style} data-text="md" data-motion="auto" className={appFont.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: PREFS_BOOT }} /></head>
      <body><PrefsProvider><NotFound /></PrefsProvider></body>
    </html>
  );
}
