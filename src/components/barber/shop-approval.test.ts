import { expect, it } from 'vitest';
import { approvalMessage, type ApprovalIssue } from './shop-approval';

it('gives an actionable message for each approval result', () => {
  const cases: [ApprovalIssue, RegExp][] = [['held', /الدعم/], ['name', /اسم/], ['location', /مصر/], ['phone', /رقم/]];
  for (const [issue, word] of cases) expect(approvalMessage(issue)).toMatch(word);
  expect(approvalMessage(null)).toMatch(/راجع بيانات المحل/);
});
