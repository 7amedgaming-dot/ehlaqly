import 'server-only';
import { SITE } from '@/lib/site';
import { logLine } from './db-down';
import { deliver, mailReady } from './mail';
import { admin } from './otp';

type PaymentEvent = {
  id: string;
  attempt: number;
  event: 'submitted' | 'paid' | 'failed' | 'receipt' | 'refund';
  invoice: string;
  shop: string;
  plan: string;
  /** «quota_addon»: extra bookings, so `plan` is the add-on's name */ kind?: string;
  method: 'vodafone_cash' | 'instapay' | 'coupon' | 'cash' | 'bank';
  amount: number;
  at: string;
  number?: number | null;
  cycle?: 'month' | 'year';
  period_start?: string | null;
  period_end?: string | null;
  /** The owner's real e-mail for «receipt» and «refund»; null when the owner has none. */
  to?: string | null;
  refund?: { egp: number; method: string; reason: string; total: number } | null;
};

const status = { submitted: 'دفعة اشتراك وصلت للمراجعة', paid: 'دفعة اشتراك اتأكدت', failed: 'دفعة اشتراك اترفضت' } as const;
const METHOD: Record<string, string> = { vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي', coupon: 'كوبون', bank: 'تحويل بنكي', cash: 'كاش' };
const cairoDay = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo' }) : '—';

/** The admin summary for submitted / paid / refused transfers. */
function adminMail(entry: PaymentEvent): [string, string] {
  const label = status[entry.event as keyof typeof status];
  const time = new Date(entry.at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' });
  return [`احلقلي · ${label}`, `${label}
المحل: ${entry.shop}
${entry.kind === 'quota_addon' ? 'الإضافة' : 'الباقة'}: ${entry.plan}
المبلغ: ${entry.amount} جنيه
طريقة الدفع: ${METHOD[entry.method] ?? entry.method}
وقت العملية: ${time}
رقم الطلب: ${entry.invoice}

افتح لوحة المدفوعات بحساب الإدارة لمراجعة التفاصيل وصورة التحويل:
${SITE}/admin#payments`];
}

/** The owner's copy: the paid invoice, or a refund on it (R19.11). */
function ownerMail(entry: PaymentEvent): [string, string] {
  const link = `${SITE}/barber/plan-invoice/${entry.invoice}`;
  if (entry.event === 'refund' && entry.refund) {
    return [`احلقلي · رجعلك ${entry.refund.egp} جنيه`, `رجّعنالك ${entry.refund.egp} جنيه من فاتورة الاشتراك رقم ${entry.number ?? ''}.
المحل: ${entry.shop}
رجعت عن طريق: ${METHOD[entry.refund.method] ?? entry.refund.method}
السبب: ${entry.refund.reason}
اللي رجع من الفاتورة لحد دلوقتي: ${entry.refund.total} جنيه من ${entry.amount} جنيه

الفاتورة:
${link}`];
  }
  return [`احلقلي · فاتورة اشتراكك رقم ${entry.number ?? ''}`, `دفعتك اتأكدت، شكرًا.
المحل: ${entry.shop}
${entry.kind === 'quota_addon' ? `الإضافة: ${entry.plan}` : `الباقة: ${entry.plan} · ${entry.cycle === 'year' ? 'سنة' : 'شهر'}`}
المدة: ${cairoDay(entry.period_start)} – ${cairoDay(entry.period_end)}
المبلغ: ${entry.amount} جنيه
طريقة الدفع: ${METHOD[entry.method] ?? entry.method}

افتح الفاتورة واطبعها أو احفظها PDF:
${link}`];
}

// Invoice events are committed with the payment. The same cron used for push retries pending mail.
export async function flushSubscriptionPaymentEmails() {
  if (!mailReady()) return;
  try {
    const db = admin();
    const { data, error } = await db.rpc('claim_subscription_payment_emails');
    if (error) { console.error(logLine(`payment mail: claim failed: ${error.message}`)); return; }
    const alerts = process.env.PAYMENT_ALERT_EMAIL?.trim() || 'ehlaqly@ehlaqly.com';
    await Promise.all(((data ?? []) as PaymentEvent[]).map(async (entry) => {
      const forOwner = entry.event === 'receipt' || entry.event === 'refund';
      let sent = false;
      if (forOwner && !entry.to) {
        sent = true;   // no real e-mail on the account: the in-app notification is all the owner gets
      } else {
        const [subject, text] = forOwner ? ownerMail(entry) : adminMail(entry);
        try {
          await deliver(forOwner ? entry.to! : alerts, subject, text, undefined, `subscription-payment/${entry.id}`);
          sent = true;
        } catch (e) { console.error(`payment mail: send failed (${entry.id}): ${(e as Error).message}`); }   // the queue retries it
      }
      const { error: fe } = await db.rpc('finish_subscription_payment_email', { p_id: entry.id, p_attempt: entry.attempt, p_sent: sent });
      if (fe) console.error(logLine(`payment mail: finish failed (${entry.id}): ${fe.message}`));
    }));
  } catch (e) { console.error(`payment mail: flush failed: ${(e as Error).message}`); }   // must not interrupt payment or push
}
