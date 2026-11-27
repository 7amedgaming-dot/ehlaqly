import { expect, it } from 'vitest';
import { staffInviteInput } from './staff-join';

it('accepts existing and new invite lengths and strips separators on paste', () => {
  expect(staffInviteInput('abcd-efgh-23')).toBe('ABCDEFGH23');
  expect(staffInviteInput('abcd-efgh-2345')).toBe('ABCDEFGH2345');
  expect(staffInviteInput('abcd-efgh-2345-extra')).toBe('ABCDEFGH2345');
});
