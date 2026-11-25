import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Sans_Arabic, Lalezar } from 'next/font/google';
import { AppProvider } from '@/lib/session';
import Intro from '@/components/Intro';
import RatePrompt from '@/components/RatePrompt';
import SessionSync from '@/components/SessionSync';
import ChunkReload from '@/components/ChunkReload';
import { PwaSetup } from '@/components/InstallApp';
import { PrefsProvider } from '@/components/PrefsProvider';
import { PREFS_BOOT } from '@/lib/prefs';
import './globals.css';

const plex = IBM_Plex_Sans_Arabic({ subsets: ['arabic'], weight: ['400', '500', '600', '700'], variable: '--font-plex', display: 'swap' });
const lalezar = Lalezar({ subsets: ['arabic'], weight: '400', variable: '--font-lalezar', display: 'swap' });

export const metadata: Metadata = {
  title: 'احلقلي',
  description: 'احجز دورك عند الحلاق من غير ما تستنى: شوف الكراسي الفاضية حواليك، احجز، واتحرك لما دورك يقرّب.',
  manifest: '/manifest.webmanifest',
  applicationName: 'احلقلي',
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  // Opens full-screen like an app when added to the iPhone home screen.
  appleWebApp: { capable: true, title: 'احلقلي', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#F5F1EA' }, { media: '(prefers-color-scheme: dark)', color: '#14120F' }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" data-style="current" data-text="md" data-motion="auto" className={`${plex.variable} ${lalezar.variable}`} suppressHydrationWarning>
      <head>
        {/* settings (theme, style, language…) before the first paint, so nothing flashes */}
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT }} />
      </head>
      <body>
        <ChunkReload />
        <PwaSetup />
        <AppProvider extra={<><Intro /><SessionSync /></>}><PrefsProvider>{children}<RatePrompt /></PrefsProvider></AppProvider>
      </body>
    </html>
  );
}
