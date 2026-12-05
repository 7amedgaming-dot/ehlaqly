import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { AppProvider } from '@/lib/session';
import Intro from '@/components/Intro';
import RatePrompt from '@/components/RatePrompt';
import DialogHost from '@/components/Dialogs';
import { LoadErrorHost, SkipLink } from '@/components/ui';
import SessionSync from '@/components/SessionSync';
import MaintenanceBanner from '@/components/MaintenanceBanner';
import { PlatformBanners, TermsReconsent } from '@/components/PlatformNotices';
import ChunkReload from '@/components/ChunkReload';
import AppLinks from '@/components/AppLinks';
import ReferralClaim from '@/components/ReferralClaim';
import { PwaSetup } from '@/components/InstallApp';
import { PrefsProvider } from '@/components/PrefsProvider';
import { PREFS_BOOT } from '@/lib/prefs';
import { SITE } from '@/lib/site';
import './globals.css';

// Montserrat Arabic (SIL Open Font License, src/fonts): the whole app, text and headings, in its SemiBold cut.
const montserrat = localFont({ src: '../fonts/Montserrat-Arabic-SemiBold.ttf', weight: '100 900', style: 'normal', variable: '--font-main', display: 'swap' });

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
  // link previews (WhatsApp, Facebook...): pages that set their own openGraph replace this one
  metadataBase: new URL(SITE),
  openGraph: {
    siteName: 'احلقلي', locale: 'ar_EG', type: 'website', url: '/',
    title: 'احلقلي · احجز دورك عند الحلاق',
    description: 'احجز دورك عند الحلاق من غير ما تستنى: شوف الكراسي الفاضية حواليك، احجز، واتحرك لما دورك يقرّب.',
    images: [{ url: '/brand/logo.png', width: 1254, height: 1254, alt: 'احلقلي' }],
  },
  twitter: { card: 'summary', images: ['/brand/logo.png'] },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#F5F1EA' }, { media: '(prefers-color-scheme: dark)', color: '#14120F' }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" data-style="current" data-text="md" data-motion="auto" className={montserrat.variable} suppressHydrationWarning>
      <head>
        {/* settings (theme, style, language…) before the first paint, so nothing flashes */}
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT }} />
      </head>
      <body>
        <ChunkReload />
        <AppLinks />
        <AppProvider extra={<><SessionSync /><ReferralClaim /></>}><PrefsProvider><SkipLink /><PwaSetup /><Intro /><MaintenanceBanner /><PlatformBanners />{children}<TermsReconsent /><RatePrompt /><DialogHost /><LoadErrorHost /></PrefsProvider></AppProvider>
      </body>
    </html>
  );
}
