import { expect, it } from 'vitest';
import { approvalMessage, type ApprovalIssue } from './shop-approval';

it('gives an actionable message for each approval result', () => {
  const cases: [ApprovalIssue, RegExp][] = [['held', /الدعم/], ['name', /اسم/], ['location', /مصر/], ['phone', /رقم/]];
  for (const [issue, word] of cases) expect(approvalMessage(issue)).toMatch(word);
  expect(approvalMessage(null)).toMatch(/راجع بيانات المحل/);
});

it('explains each hidden reason on its own', async () => {
  const { hiddenMessage, fixInShopData } = await import('./shop-approval');
  expect(hiddenMessage('subscription')).toMatch(/الاشتراك/);
  expect(hiddenMessage('plan')).toMatch(/باقتك/);
  expect(hiddenMessage('held')).toMatch(/الدعم/);
  expect(hiddenMessage('review')).toMatch(/راجع بيانات المحل/);
  expect(fixInShopData('phone')).toBe(true);
  expect(fixInShopData('subscription')).toBe(false);
});
