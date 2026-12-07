import { appFont } from './font';
import NotFound from './not-found';
import './globals.css';

export default function GlobalNotFound() {
  return <html lang="ar" dir="rtl" className={appFont.variable}><body><NotFound /></body></html>;
}
