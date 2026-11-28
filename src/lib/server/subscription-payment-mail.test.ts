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
