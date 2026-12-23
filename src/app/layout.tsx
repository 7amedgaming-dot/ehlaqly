import type { Metadata, Viewport } from 'next';
import { appFont } from './font';
import { AppProvider } from '@/lib/session';
import Intro from '@/components/Intro';
import RatePrompt from '@/components/RatePrompt';
import DialogHost from '@/components/Dialogs';
import ModalKeys from '@/components/ModalKeys';
import { LoadErrorHost, SkipLink } from '@/components/ui';
import SessionSync from '@/components/SessionSync';
import MaintenanceBanner from '@/components/MaintenanceBanner';
import { PlatformBanners, TermsReconsent } from '@/components/PlatformNotices';
import ChunkReload from '@/components/ChunkReload';
import AppLinks from '@/components/AppLinks';
import MetaPixel from '@/components/MetaPixel';
import ReferralClaim from '@/components/ReferralClaim';
import { PwaSetup } from '@/components/InstallApp';
import AndroidUpdate from '@/components/AndroidUpdate';
import { PrefsProvider } from '@/components/PrefsProvider';
import { DEFAULT_PREFS, PREFS_BOOT } from '@/lib/prefs';
import { SITE } from '@/lib/site';
import './globals.css';
import './liquid-glass.css';
import './glass-ui.css';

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
  themeColor: '#F0F5FD',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" data-theme="light" data-style={DEFAULT_PREFS.style} data-text="md" data-motion="auto" className={appFont.variable} suppressHydrationWarning>
      <head>
        {/* settings (theme, style, language…) before the first paint, so nothing flashes */}
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT }} />
      </head>
      <body>
        <ChunkReload />
        <AppLinks />
        <MetaPixel />
        <AppProvider extra={<><SessionSync /><ReferralClaim /></>}><PrefsProvider><SkipLink /><PwaSetup /><AndroidUpdate /><Intro /><MaintenanceBanner /><PlatformBanners />{children}<TermsReconsent /><RatePrompt /><DialogHost /><ModalKeys /><LoadErrorHost /></PrefsProvider></AppProvider>
      </body>
    </html>
  );
}
