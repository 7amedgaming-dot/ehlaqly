import { expect, it } from 'vitest';
import { translate } from './i18n';

it('translates the barber’s primary navigation and preview controls', () => {
  expect(translate('en', 'بيانات المحل')).toBe('Shop details');
  expect(translate('en', 'دي معاينة')).toBe('Preview');
  expect(translate('en', 'خروج')).toBe('Sign out');
  expect(translate('ar', 'دي معاينة')).toBe('دي معاينة');
  expect(translate('en', 'محل متوسط')).toBe('Medium shop');
  expect(translate('en', 'أيام الإجازة')).toBe('Days off');
});
