'use client';
import { useCallback, useEffect, useState } from 'react';
import { askConfirm } from '@/components/Dialogs';
import { latinDigits } from '@/lib/format';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { n } from './shared';

const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' });
type Cycle = 'month' | 'year';
type Quote = { plan_name: string; month: number | null; year: number | null; starts_at: string; last_paid: { egp: number; at: string } | null };
type Saved = { number: number; egp: number; period_end: string };

/**
 * A3.6: a plan payment that reached احلقلي outside the app. It renews the shop's own plan at today's price;
 * the database refuses any other amount, a repeated transfer number, and a second write of the same form.
 */
export default function OutsidePayment({ shop, onDone }: { shop: { id: string; name: string }; onDone: (message: string) => void }) {
  const t = useT();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [cycle, setCycle] = useState<Cycle>('month');
  const [method, setMethod] = useState('cash');
  const [egp, setEgp] = useState('');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [key, setKey] = useState(() => crypto.randomUUID());   // one per payment: a retry after a lost reply writes nothing new
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setQuote(await call<Quote>('admin_outside_payment_quote', { p_shop: shop.id })); }
    catch (e) { setError((e as Error).message); }
  }, [shop.id]);
  useEffect(() => { void load(); }, [load]);

  const price = quote?.[cycle] ?? null;
  const amount = Number(latinDigits(egp)) || 0;
  const save = async () => {
    const title = t('سجّل الدفعة');
    const question = t('وصلك {egp} جنيه من «{shop}»؟ الاشتراك هيتجدد وهتطلع فاتورة.', { egp: n(amount), shop: shop.name });
    if (!await askConfirm(question, { title, ok: title, cancel: t('إلغاء'), danger: false })) return;
    setBusy(true); setError('');
    try {
      const r = await call<Saved>('admin_record_outside_payment', { p_shop: shop.id, p_cycle: cycle, p_method: method, p_egp: amount, p_ref: ref, p_note: note, p_key: key });
      setKey(crypto.randomUUID()); setEgp(''); setRef(''); setNote('');
      void load();
      onDone(t('الدفعة اتسجلت، فاتورة رقم {number}. الاشتراك لحد {date}.', { number: r.number, date: day(r.period_end) }));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <b className="small">{t('دفعة اشتراك وصلت بره التطبيق')}</b>
      {quote?.plan_name && <span className="small muted">
        {t('باقة {plan} · شهر {month} جنيه · سنة {year} جنيه', { plan: quote.plan_name, month: quote.month == null ? '—' : n(quote.month), year: quote.year == null ? '—' : n(quote.year) })}
        <br />{t('المدة هتبدأ {date}', { date: day(quote.starts_at) })}
        {quote.last_paid && <> · {t('آخر دفعة {egp} جنيه يوم {date}', { egp: n(quote.last_paid.egp), date: day(quote.last_paid.at) })}</>}
      </span>}
      <div className="two-inputs">
        <label className="field">{t('المدة')}<select className="input" value={cycle} onChange={(e) => setCycle(e.target.value as Cycle)}>
          <option value="month">{t('شهر')}</option><option value="year">{t('سنة')}</option></select></label>
        <label className="field">{t('وصلت إزاي')}<select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="cash">{t('كاش')}</option><option value="bank">{t('تحويل بنكي')}</option>
          <option value="vodafone_cash">{t('فودافون كاش')}</option><option value="instapay">{t('إنستاباي')}</option></select></label>
      </div>
      <div className="two-inputs">
        <label className="field">{t('المبلغ اللي وصل')}<input className="input num" inputMode="numeric" value={egp} required onChange={(e) => setEgp(e.target.value)} /></label>
        <label className="field">{method === 'cash' ? t('رقم الإيصال (اختياري)') : t('رقم التحويل')}<input className="input" dir="ltr" value={ref} required={method !== 'cash'} maxLength={80} onChange={(e) => setRef(e.target.value)} /></label>
      </div>
      <label className="field">{t('ملاحظة')}<input className="input" value={note} required minLength={3} maxLength={180} onChange={(e) => setNote(e.target.value)} /></label>
      <span className="small muted">{t('المبلغ كامل بس، مفيش دفع جزئي. لو المحل هيغيّر الباقة، غيّرها الأول من «الباقة والحدود».')}</span>
      {!!amount && price != null && amount !== price && <p className="err">{t('المبلغ المطلوب {egp} جنيه.', { egp: n(price) })}</p>}
      {error && <p className="err" role="alert">{t(error)}</p>}
      <button className="btn sm" disabled={busy || price == null || amount !== price}>{t('سجّل الدفعة')}</button>
    </form>
  );
}
