import { latinDigits, PHONE_RE } from './format';

export const RECEIPT_MAX = 1024 * 1024;
export const isReceiptMime = (mime: string): mime is 'image/jpeg' | 'image/png' => mime === 'image/jpeg' || mime === 'image/png';

export function transferPhone(value: string): string | null {
  const phone = latinDigits(value.trim()).replace(/[\s-]/g, '').replace(/^(?:\+20|0020)/, '0');
  return PHONE_RE.test(phone) ? phone : null;
}
