import localFont from 'next/font/local';

export const appFont = localFont({
  src: '../fonts/Montserrat-Arabic-Bold.woff2',
  weight: '700',
  style: 'normal',
  variable: '--font-main',
  display: 'swap',
});