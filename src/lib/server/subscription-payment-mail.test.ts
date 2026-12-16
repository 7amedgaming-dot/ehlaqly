import { expect, it, vi } from 'vitest';
import { flushSubscriptionPaymentEmails } from './subscription-payment-mail';

const { rpc, deliver } = vi.hoisted(() => ({ rpc: vi.fn(), deliver: vi.fn() }));
vi.mock('./otp', () => ({ admin: () => ({ rpc }) }));
vi.mock('./mail', () => ({ deliver, mailReady: () => true }));

it('sends an administrative summary without exposing the receipt and retries rejected mail', async () => {
  vi.stubEnv('PAYMENT_ALERT_EMAIL', '');
  const entry = { id: 'email-1', attempt: 1, event: 'submitted', shop: 'محل تجربة', plan: 'باقة',
    amount: 320, invoice: 'invoice-1', method: 'instapay', at: '2026-11-28T12:00:00Z' };
  rpc.mockImplementation(async (name) => ({ data: name === 'claim_subscription_payment_emails' ? [entry] : null }));
  deliver.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  try {
    await flushSubscriptionPaymentEmails();
    expect(deliver).toHaveBeenCalledWith('ehlaqly@ehlaqly.com', expect.stringContaining('وصلت للمراجعة'),
      expect.stringContaining('/admin#payments'), undefined, 'subscription-payment/email-1');
    expect(rpc).toHaveBeenLastCalledWith('finish_subscription_payment_email', { p_id: entry.id, p_attempt: 1, p_sent: false });
    entry.attempt = 2;
    await flushSubscriptionPaymentEmails();
    expect(rpc).toHaveBeenLastCalledWith('finish_subscription_payment_email', { p_id: entry.id, p_attempt: 2, p_sent: true });
  } finally { vi.unstubAllEnvs(); }
});

it('sends the owner the paid invoice and each refund, and skips an owner without a real e-mail (R19.11)', async () => {
  rpc.mockReset(); deliver.mockReset();
  const base = { attempt: 1, shop: 'محل تجربة', plan: 'باقة', amount: 1000, invoice: 'invoice-9', method: 'instapay', at: '2026-12-01T12:00:00Z',
    number: 42, cycle: 'month', period_start: '2026-12-01T00:00:00Z', period_end: '2027-01-01T00:00:00Z' };
  const entries = [
    { ...base, id: 'mail-receipt', event: 'receipt', to: 'owner@example.com' },
    { ...base, id: 'mail-refund', event: 'refund', to: 'owner@example.com', refund: { egp: 300, method: 'cash', reason: 'خصم', total: 300 } },
    { ...base, id: 'mail-none', event: 'receipt', to: null },
    { ...base, id: 'mail-addon', event: 'receipt', to: 'owner@example.com', kind: 'quota_addon', plan: 'حجوزات إضافية: 25' },
  ];
  rpc.mockImplementation(async (name) => ({ data: name === 'claim_subscription_payment_emails' ? entries : null }));
  deliver.mockResolvedValue(undefined);
  await flushSubscriptionPaymentEmails();
  expect(deliver).toHaveBeenCalledTimes(3);
  expect(deliver).toHaveBeenCalledWith('owner@example.com', expect.stringContaining('رقم 42'),
    expect.stringContaining('الإضافة: حجوزات إضافية: 25\n'), undefined, 'subscription-payment/mail-addon');
  expect(deliver).toHaveBeenCalledWith('owner@example.com', expect.stringContaining('رقم 42'),
    expect.stringContaining('/barber/plan-invoice/invoice-9'), undefined, 'subscription-payment/mail-receipt');
  expect(deliver).toHaveBeenCalledWith('owner@example.com', expect.stringContaining('300'),
    expect.stringContaining('السبب: خصم'), undefined, 'subscription-payment/mail-refund');
  for (const id of ['mail-receipt', 'mail-refund', 'mail-none', 'mail-addon']) {
    expect(rpc).toHaveBeenCalledWith('finish_subscription_payment_email', { p_id: id, p_attempt: 1, p_sent: true });
  }
});
