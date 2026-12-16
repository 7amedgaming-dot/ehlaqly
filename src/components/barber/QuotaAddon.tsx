'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import { askConfirm } from '@/components/Dialogs';
import Icon from '@/components/Icon';
import { ErrorNote } from '@/components/ui';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';
import { PayNow, type Invoice, type Targets } from './PayNow';

type Method = 'vodafone_cash' | 'instapay';
type AddonOrder = Invoice & { quantity: number; cycle_end_exclusive: string };
type AddonStatus = { available: boolean; capacity?: number; extra?: number; used?: number; cycle_end_exclusive?: string;
  options?: { quantity: number; egp: number }[]; pending: AddonOrder | null; targets?: Targets };

const n = (x: number) => x.toLocaleString(uiLocale());
const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });

/**
 * Extra bookings for this month's cycle (#501), paid by transfer like a plan. Prices, limits and who may order
 * come from the database; a shop that cannot order sees nothing here.
 */
export default function QuotaAddon({ shopId, onChange }: { shopId: string; onChange?: () => void }) {
  const t = useT();
  const [st, setSt] = useState<AddonStatus | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const next = await call<AddonStatus>('quota_addon_status', { p_shop: shopId });
      if (id === sequence.current) { setSt(next); setErr(null); }
    } catch (e) { if (id === sequence.current) setErr((e as Error).message); }
  }, [shopId]);
  useEffect(() => { void load(); }, [load]);

  const submitted = st?.pending?.submitted_at;
  const refresh = useCallback(async () => {
    await load();
    if (submitted) onChange?.();
  }, [load, submitted, onChange]);
  useEffect(() => {
    if (busy || (!st?.available && !submitted)) return;
    const resume = () => { if (!document.hidden) void refresh(); };
    window.addEventListener('focus', resume);
    return () => window.removeEventListener('focus', resume);
  }, [busy, refresh, st?.available, submitted]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); await load(); onChange?.(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  const order = (quantity: number, method: Method) => run(() => call('quota_addon_order', { p_shop: shopId, p_quantity: quantity, p_method: method }));
  const cancel = async () => {
    if (!(await askConfirm(t('تلغي طلب الحجوزات الإضافية؟ لو حوّلت فلوس متلغيش، كلّم الدعم الأول.'), { danger: true, ok: t('إلغي الطلب') }))) return;
    await run(() => call('quota_addon_cancel', { p_shop: shopId }));
  };

  if (!st) return err ? <ErrorNote error={err} /> : null;
  const pending = st.pending;
  if (!st.available && !pending) return null;
  const targets = st.targets ?? {};
  const chosen = st.options?.find((o) => o.quantity === pick);
  const left = Math.max(0, (st.capacity ?? 0) - (st.used ?? 0));
  const until = st.cycle_end_exclusive;

  return (
    <section className="card grid gap-3" id="quota-addon" aria-labelledby="quota-addon-title">
      <h2 className="desk-h" id="quota-addon-title"><Icon name="plus" size={22} />{t('حجوزات إضافية')}</h2>
      {st.available && until && (
        <p className={`note${left === 0 ? ' warn' : ''}`}><Icon name="info" size={18} />
          <span>{t('استخدمت {used} من {all} حجز. الرصيد بيتجدد يوم {date}.', { used: n(st.used ?? 0), all: n(st.capacity ?? 0), date: day(until) })}
            {!!st.extra && <> {t('منهم {n} إضافي.', { n: n(st.extra) })}</>}</span></p>
      )}
      {pending?.submitted_at ? (
        <div className="note ok"><Icon name="clock" size={20} />
          <span><b>{t('بنراجع دفعتك')}</b><br />{t('{n} حجز إضافي', { n: n(pending.quantity) })} · {n(pending.egp)} {t('جنيه')}
            <br />{t('أول ما نتأكد إن الفلوس وصلت، الحجوزات هتتضاف ويوصلك إشعار.')}</span></div>
      ) : pending ? (
        <>
          <PayNow key={pending.id} inv={pending} targets={targets} onSent={() => { void load(); onChange?.(); }}
            item={t('{n} حجز إضافي', { n: n(pending.quantity) })} period={t('لحد {date}', { date: day(pending.cycle_end_exclusive) })}
            onSwitch={() => order(pending.quantity, pending.provider === 'instapay' ? 'vodafone_cash' : 'instapay')} />
          <button className="btn sm danger" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => void cancel()}><Icon name="x" size={16} />{t('إلغي الطلب')}</button>
        </>
      ) : (
        <>
          <span className="small muted">{t('زوّد حجوزات للدورة دي بس. بتشتغل بعد ما نتأكد من الدفع، واللي مااستخدمتوش بيخلص مع الدورة.')}</span>
          <div className="chips" role="group" aria-label={t('اختار عدد الحجوزات')}>
            {st.options?.map((o) => (
              <button key={o.quantity} type="button" className={`chip big${pick === o.quantity ? ' on' : ''}`} aria-pressed={pick === o.quantity}
                onClick={() => setPick(o.quantity)}>{t('{n} حجز · {egp} جنيه', { n: n(o.quantity), egp: n(o.egp) })}</button>
            ))}
          </div>
          {chosen && until && (
            <>
              <b className="small">{t('ادفع {v0} جنيه بـ', { v0: n(chosen.egp) })}</b>
              <div className="pay-methods">
                <button className="pay-method" disabled={busy || !targets.vodafone} onClick={() => void order(chosen.quantity, 'vodafone_cash')}><Icon name="phone" size={22} /><b>{t('فودافون كاش أو محفظة')}</b></button>
                <button className="pay-method" disabled={busy || !(targets.instapay || targets.instapay_link)} onClick={() => void order(chosen.quantity, 'instapay')}><Icon name="wallet" size={22} /><b>{t('إنستاباي')}</b></button>
              </div>
              <span className="small muted">{t('الحجوزات دي هتشتغل لحد يوم {date}. لو الدورة خلصت قبل تأكيد الدفعة، فلوسك بترجعلك.', { date: day(until) })}</span>
            </>
          )}
        </>
      )}
      <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void refresh()}>{t('حدّث البيانات')}</button>
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}
