'use client';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { onlyPhone } from '@/lib/format';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { SUPPORT } from '@/lib/support';
import { call } from '@/lib/sb';
import { shrink } from '@/lib/shrink-photo';
import { RECEIPT_MAX, isReceiptMime, transferPhone } from '@/lib/transfer-receipt';

type PayAccount = { number: string; name?: string; link?: string; vodafone?: boolean; instapay?: boolean };
export type Targets = { vodafone?: string; instapay?: string; instapay_link?: string; name?: string; accounts?: PayAccount[]; instructions?: string; temp_days?: number };
export type Invoice = { id: string; plan: string; plan_name: string; cycle: 'month' | 'year'; egp: number; provider: 'vodafone_cash' | 'instapay' | 'coupon' | 'paymob';
  kind?: 'plan' | 'branches' | 'quota_addon'; plan_change?: 'upgrade' | 'downgrade' | null; submitted_at: string | null; status: string; created_at: string; reject_reason?: string | null; period_end?: string | null; coupon?: string | null;
  /** «ابعت صورة أوضح» from the team */ resubmit_reason?: string | null };

const n = (x: number) => x.toLocaleString(uiLocale());
export const METHOD = { vodafone_cash: 'فودافون كاش أو محفظة', instapay: 'إنستاباي', coupon: 'كوبون', paymob: 'طريقة دفع قديمة' } as const;

/** Payment instructions for an order: the amount, where to send it, then the sender details. */
export function PayNow({ inv, targets, onSent, onSwitch, item, period, submitProof, hideSwitch }: { inv: Invoice; targets: Targets; onSent: () => void; onSwitch: () => Promise<void>;
  /** what is paid for and until when, if it is not a plan */ item?: string; period?: string; hideSwitch?: boolean; submitProof?: (phone:string,mime:string,image:string,to:string)=>Promise<void> }) {
  const t = useT();
  const [payer, setPayer] = useState('');
  const [receipt, setReceipt] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (x: string) => { void navigator.clipboard?.writeText(x).then(() => { setCopied(x); setTimeout(() => setCopied(null), 2000); }); };
  const vf = inv.provider === 'vodafone_cash';
  // احلقلي's receiving accounts for this method; the barber picks the one they send to
  const accounts = (targets.accounts ?? []).filter((a) => a.vodafone || a.instapay);   // both ways shown: InstaPay, then any wallet
  const [to, setTo] = useState<string>(accounts[0]?.number ?? '');
  const send = async () => {
    setBusy(true); setErr(null);
    try {
      const phone = transferPhone(payer);
      if (!phone) throw new Error('اكتب رقم الموبايل المصري اللي حوّلت منه.');
      if (!receipt || !isReceiptMime(receipt.type)) throw new Error('اختار صورة التحويل بصيغة JPG أو PNG.');
      if (receipt.size > 15 * RECEIPT_MAX) throw new Error('الصورة كبيرة. اختار لقطة شاشة أصغر.');
      const image = await shrink(receipt, 1800).catch(() => { throw new Error('مقدرناش نفتح صورة التحويل. جرّب صورة تانية.'); });
      if (image.size > RECEIPT_MAX) throw new Error('الصورة كبيرة. اختار لقطة شاشة أصغر.');
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('مقدرناش نقرأ الصورة.'));
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.readAsDataURL(image);
      });
      if (submitProof) await submitProof(phone,image.type,base64,to);
      else await call('submit_subscription_transfer_to', {
        p_invoice: inv.id, p_payer: phone, p_ref: '', p_mime: image.type, p_image: base64, p_to: to || null,
      });
      onSent();
    }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="wallet" size={22} />{t('حوّل')} {n(inv.egp)} {t('جنيه بـ')}{t(METHOD[inv.provider])}</h2>
      <OrderSummary plan={item ?? (inv.kind === 'branches' ? t('رسوم الفروع') : inv.plan_name)} period={period} cycle={inv.cycle} method={inv.provider} total={inv.egp} coupon={inv.coupon ?? null} />
      {inv.resubmit_reason && <p className="note warn" role="status"><Icon name="info" size={18} /><span><b>{t('الإدارة طالبة تبعت التحويل تاني:')}</b> {inv.resubmit_reason}</span></p>}
      {targets.instructions && <p className="note" style={{ whiteSpace: 'pre-line' }}><Icon name="info" size={18} /><span>{targets.instructions}</span></p>}
      <ol className="grid gap-2 pay-steps" start={2}>
        <li>{t('انسخ رقم الاستلام أو افتح لينك الدفع:')}
          <div className="grid gap-3" role={accounts.length > 1 ? 'radiogroup' : undefined} aria-label={t('رقم الاستلام')}>
            {accounts.map((a) => (
              <div key={a.number} className={`grid gap-2 pay-acct${accounts.length > 1 && to === a.number ? ' on' : ''}`}>
                {accounts.length > 1 && <label className="row gap-2 small" style={{ cursor: 'pointer' }}>
                  <input type="radio" name={`pay-to-${inv.id}`} checked={to === a.number} onChange={() => setTo(a.number)} />{t('حوّلت على الرقم ده')}</label>}
                {a.instapay && <div className="pay-box">
                  <span className="instapay-mark" aria-label="InstaPay">InstaPay</span>
                  <div className="copy-row"><b className="num" dir="ltr">{a.number}</b>
                    <button className="btn sm ghost" onClick={() => copy(a.number)}>{copied === a.number ? t('اتنسخ') : t('انسخ')}</button></div>
                  {a.link && <a className="btn ghost" href={a.link} target="_blank" rel="noreferrer" onClick={() => setTo(a.number)}><Icon name="external" size={18} />{t('افتح لينك إنستاباي')}</a>}
                </div>}
                {a.vodafone && <div className="pay-box">
                  <b>{t('فودافون كاش أو أي محفظة')}</b>
                  <div className="copy-row"><b className="num" dir="ltr">{a.number}</b>
                    <button className="btn sm ghost" onClick={() => copy(a.number)}>{copied === a.number ? t('اتنسخ') : t('انسخ')}</button></div>
                  {a.name && <span className="small muted">{t('باسم:')} {a.name}</span>}
                  {vf && <a className="btn ghost" href={`tel:*9*7*${a.number}*${inv.egp}%23`} onClick={() => setTo(a.number)}><Icon name="phone" size={18} />{t('حوّل بالكود من موبايل فودافون')}</a>}
                </div>}
              </div>
            ))}
          </div>
        </li>
        <li>{t('حوّل')} <b className="num">{n(inv.egp)}</b> {t('جنيه بالظبط.')}
          <div className="copy-row"><span>{t('المبلغ:')} <b className="num">{n(inv.egp)}</b> {t('جنيه')}</span><button className="btn sm ghost" onClick={() => copy(String(inv.egp))}>{copied === String(inv.egp) ? t('اتنسخ') : t('انسخ المبلغ')}</button></div></li>
        <li>{t('اكتب رقم الموبايل اللي حوّلت منه وارفع سكرين شوت يظهر فيها مبلغ التحويل، وبعدين ابعت للمراجعة.')}</li>
      </ol>
      <label className="field"><span className="small muted">{t('رقم الموبايل اللي حوّلت منه')}</span>
        <input className="input num" dir="ltr" type="tel" inputMode="tel" value={payer} maxLength={16}
          onChange={(e) => setPayer(onlyPhone(e.target.value, 16))} placeholder="01xxxxxxxxx" /></label>
      <label className="field"><span className="small muted">{t('صورة التحويل (مطلوبة)')}</span>
        <input className="input" type="file" accept="image/jpeg,image/png" disabled={busy}
          onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} /></label>
      {!receipt && <p className="note warn"><Icon name="info" size={18} /><span>{t('مفيش إرسال من غير سكرين شوت التحويل. ارفع الصورة الأول.')}</span></p>}
      <p className="small muted">{t('صورة التحويل بتظهر لإدارة احلقلي أثناء المراجعة. غطّي الرصيد وأي بيانات مش مرتبطة بالتحويل.')}</p>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn lg" disabled={busy || !transferPhone(payer) || !receipt} onClick={send}><Icon name="check" size={22} />{busy ? t('بنبعت...') : t('حوّلت، ابعت للمراجعة')}</button>
      {!hideSwitch && <button className="link-btn small" disabled={busy} onClick={() => void onSwitch()}>{t('عايز أدفع بـ')}{vf ? t('إنستاباي') : t('فودافون كاش أو محفظة')} {t('بدل كده')}</button>}
      {SUPPORT.whatsapp && <a className="btn ghost" data-lp="support_whatsapp:pay" target="_blank" rel="noopener noreferrer"
        href={`https://wa.me/${SUPPORT.whatsapp}?text=${encodeURIComponent(`${t('محتاج مساعدة في دفع الاشتراك على احلقلي.')} ${n(inv.egp)} ${t('جنيه')} · ${t(METHOD[inv.provider])} · ${inv.id.slice(0, 8)}`)}`}>
        <Icon name="whatsapp" size={18} />{t('مش عارف تدفع؟ كلّمنا واتساب')}</a>}
    </section>
  );
}

/** «طلبك»: what is being paid, in one card (the amounts come from the database quote or the invoice). */
export function OrderSummary({ plan, period, cycle, method, total, full, coupon }: { plan: string; period?: string; cycle: 'month' | 'year'; method: keyof typeof METHOD;
  total: number; full?: number | null; coupon?: string | null }) {
  const t = useT();
  return (
    <div className="order-sum">
      <b className="small">{t('طلبك')}</b>
      <div className="order-row"><span className="muted">{period ? t('الإضافة') : t('الباقة')}</span><b>{plan}</b></div>
      <div className="order-row"><span className="muted">{t('المدة')}</span><span>{period ?? (cycle === 'month' ? t('شهري') : t('سنوي'))}</span></div>
      <div className="order-row"><span className="muted">{t('طريقة الدفع')}</span><span>{t(METHOD[method])}</span></div>
      {coupon && <div className="order-row"><span className="muted">{t('كوبون')}</span><span dir="auto">{coupon}</span></div>}
      {full != null && <div className="order-row"><span className="muted">{t('السعر قبل الخصم')}</span><s className="num muted">{n(full)} {t('جنيه')}</s></div>}
      <div className="order-row order-total"><span>{t('تدفع دلوقتي')}</span><b className="num">{n(total)} {t('جنيه')}</b></div>
    </div>
  );
}
