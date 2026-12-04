import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST as sms } from '@/app/api/otp/send/route';
import { POST as phoneEmail } from '@/app/api/password/email/route';
import { POST as email } from '@/app/api/password/email-account/route';

const mocks = vi.hoisted(() => ({
  after: vi.fn<(send: () => Promise<void>) => void>(),
  allow: vi.fn(),
  owner: vi.fn(),
  recoveryEmail: vi.fn(),
  issue: vi.fn(),
  echo: vi.fn(),
}));
vi.mock('next/server', async actual => ({ ...await actual<typeof import('next/server')>(), after: mocks.after }));
vi.mock('@/lib/server/accounts', () => ({
  phoneOwner: mocks.owner, loginOwner: mocks.owner, recoveryEmailFor: mocks.recoveryEmail,
}));
vi.mock('@/lib/server/mail', () => ({
  mailOn: () => true, emailOk: () => true, normEmail: (s: string) => s,
  maskEmail: () => 'm***@example.test', issueMailCode: mocks.issue,
}));
vi.mock('@/lib/server/otp', () => ({
  allow: mocks.allow, devEcho: mocks.echo, issueCode: mocks.issue,
  clientIp: () => '203.0.113.8', otpOn: () => true, codeChannel: () => 'sms',
}));
vi.mock('@/lib/server/wa-verify', () => ({}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.allow.mockResolvedValue(true);
  mocks.recoveryEmail.mockResolvedValue('mail@example.test');
  mocks.issue.mockResolvedValue({ error: 'Provider unavailable', status: 502 });
});

const send = (body: Record<string, string>) => new NextRequest('http://localhost/', { method: 'POST', body: JSON.stringify(body) });

it.each([
  ['SMS', () => sms(send({ phone: '+201000000001', purpose: 'reset' }))],
  ['recovery email for a phone', () => phoneEmail(send({ phone: '+201000000001' }))],
  ['email address', () => email(send({ email: 'mail@example.test' }))],
] as const)('returns the same %s response before account lookup or delivery', async (_label, post) => {
  mocks.owner.mockResolvedValueOnce(null).mockResolvedValueOnce('fixture-user');
  const unknown = await post();
  const known = await post();
  expect(known.status).toEqual(unknown.status);
  expect(known.headers.get('Cache-Control')).toEqual('no-store');
  expect(await known.json()).toEqual(await unknown.json());
  expect(mocks.owner).not.toHaveBeenCalled();
  await mocks.after.mock.calls[0][0]();
  expect(mocks.issue).not.toHaveBeenCalled();
  await mocks.after.mock.calls[1][0]();
  expect(mocks.issue).toHaveBeenCalledTimes(1);
});

it('rate-limits recovery before looking up the account or scheduling delivery', async () => {
  mocks.allow.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect((await sms(send({ phone: '+201000000001', purpose: 'reset' }))).status).toBe(429);
  expect(mocks.owner).not.toHaveBeenCalled();
  expect(mocks.after).not.toHaveBeenCalled();
});

it('keeps the local development code available', async () => {
  mocks.echo.mockReturnValue(true);
  mocks.owner.mockResolvedValue('fixture-user');
  mocks.issue.mockResolvedValue({ devCode: '123456' });
  const response = await email(send({ email: 'mail@example.test' }));
  expect(await response.json()).toMatchObject({ devCode: '123456' });
  expect(mocks.after).not.toHaveBeenCalled();
});
