import { expect, it } from 'vitest';
import { isReceiptMime, transferPhone } from './transfer-receipt';

it('normalizes Egyptian sender numbers and only accepts raster receipt formats', () => {
  expect(transferPhone('+٢٠ ١٠ ٩٩٩٩٨٨٨٨')).toBe('01099998888');
  expect(transferPhone('00201099998888')).toBe('01099998888');
  expect(transferPhone('Ahmed')).toBeNull();
  expect(transferPhone('01699998888')).toBeNull();
  expect(isReceiptMime('image/png')).toBe(true);
  expect(isReceiptMime('image/jpeg')).toBe(true);
  expect(isReceiptMime('image/svg+xml')).toBe(false);
});
