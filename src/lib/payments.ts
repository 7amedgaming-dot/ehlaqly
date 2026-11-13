/**
 * Payment provider boundary. The MVP runs in demo mode (no money moves).
 * Next step: implement PaymobProvider (test mode first) using PAYMOB_* env vars,
 * create the payment intention on the server (route handler), and confirm it from
 * an HMAC-verified webhook at /api/payments/webhook. Cash and InstaPay stay
 * "shop confirms receipt".
 */
import type { PayMethod } from './types';

export interface PaymentRequest {
  ticketId: string;
  amountEgp: number;
  method: PayMethod;
  customerPhone?: string;
}
export interface PaymentResult {
  status: 'paid' | 'pending' | 'failed';
  redirectUrl?: string;
  providerRef?: string;
}
export interface PaymentProvider {
  pay(req: PaymentRequest): Promise<PaymentResult>;
}

export const demoProvider: PaymentProvider = {
  async pay(req) {
    if (req.method === 'cash' || req.method === 'instapay') return { status: 'pending' };
    return { status: 'paid', providerRef: `demo-${req.ticketId}` };
  },
};
