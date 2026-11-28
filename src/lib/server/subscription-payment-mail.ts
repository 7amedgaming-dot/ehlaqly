import { SITE } from '@/lib/site';
import { deliver, mailReady } from './mail';
import { admin } from './otp';

type PaymentEvent = {
  id: string;
  attempt: number;
  event: 'submitted' | 'paid' | 'failed';
  invoice: string;
  shop: string;
  plan: string;
  method: 'vodafone_cash' | 'instapay';
  amount: number;
  at: string;
};

const status = { submitted: 'دفعة اشتراك وصلت للمراجعة', paid: 'دفعة اشتراك اتأكدت', failed: 'دفعة اشتراك اترفضت' } as const;

// Invoice events are committed with the payment. The same cron used for push retries pending mail.
export async function flushSubscriptionPaymentEmails() {
  if (!mailReady()) return;
  try {
    const db = admin();
    const { data, error } = await db.rpc('claim_subscription_payment_emails');
    if (error) return;
    const to = process.env.PAYMENT_ALERT_EMAIL?.trim() || 'ehlaqly@ehlaqly.com';
    await Promise.all(((data ?? []) as PaymentEvent[]).map(async (entry) => {
      const label = status[entry.event];
      const method = entry.method === 'instapay' ? 'إنستاباي' : 'فودافون كاش';
      const time = new Date(entry.at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' });
      const text = `${label}
المحل: ${entry.shop}
الباقة: ${entry.plan}
المبلغ: ${entry.amount} جنيه
طريقة الدفع: ${method}
وقت العملية: ${time}
رقم الطلب: ${entry.invoice}

افتح لوحة المدفوعات بحساب الإدارة لمراجعة التفاصيل وصورة التحويل:
${SITE}/admin#payments`;
      let sent = false;
      try {
        await deliver(to, `احلقلي · ${label}`, text, undefined, `subscription-payment/${entry.id}`);
        sent = true;
      } catch { /* The queue will retry this event. */ }
      await db.rpc('finish_subscription_payment_email', { p_id: entry.id, p_attempt: entry.attempt, p_sent: sent });
    }));
  } catch { /* A mail or database outage must not interrupt payment or push. */ }
}
