import { isPhone } from '@/lib/phone';

export function bookingWhatsApp(phone: string) {
  if (!isPhone(phone)) return null;
  return 'https://wa.me/' + (phone.startsWith('+') ? phone.slice(1) : '2' + phone);
}
