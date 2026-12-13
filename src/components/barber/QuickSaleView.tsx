'use client';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { onlyDigits, onlyPhone } from '@/lib/format';
export type QuickSale = { amount: string; pay: 'cash' | 'instapay' | 'credit'; key: string; name: string; phone: string };
const QUICK_PAYS = [['cash', 'كاش'], ['instapay', 'تحويل'], ['credit', 'آجل']] as const;
/** Actual POS form. All actions are supplied by its caller; no network or storage here. */
export default function QuickSaleView({ quick, onChange, onSell, onDetailed, err = null, note = null, waiting = 0, busy = false, preview = false }: { quick: QuickSale; onChange: (v: QuickSale) => void; onSell: () => void; onDetailed: () => void; err?: string | null; note?: string | null; waiting?: number; busy?: boolean; preview?: boolean }) {
  const tr = useT();
  return (<div className="card grid gap-3 quick-sale" aria-label={tr('بيع سريع بالمبلغ')}>
            <b>{tr('بيع سريع بالمبلغ')}</b>
            <input className="input num quick-amt" dir="ltr" inputMode="numeric" placeholder="0" aria-label={tr('المبلغ')}
              disabled={preview} value={quick.amount} onChange={(e) => onChange({ ...quick, amount: onlyDigits(e.target.value, 6) })}
              onKeyDown={(e) => { if (e.key === 'Enter') onSell(); }} />
            <div className="seg-tabs" role="radiogroup" aria-label={tr('الدفع بـ')}>
              {QUICK_PAYS.map(([m, l]) => (
                <button key={m} type="button" disabled={preview} role="radio" aria-checked={quick.pay === m} className={quick.pay === m ? 'on' : ''}
                  onClick={() => onChange({ ...quick, pay: m })}>{tr(l)}</button>
              ))}
            </div>
            {quick.pay === 'credit' && (
              <div className="two-inputs">
                <input className="input" placeholder={tr('اسم الزبون')} aria-label={tr('اسم الزبون')} disabled={preview} maxLength={60} value={quick.name} onChange={(e) => onChange({ ...quick, name: e.target.value })} />
                <input className="input num" dir="ltr" type="tel" inputMode="tel" placeholder={tr('رقم الموبايل')} aria-label={tr('رقم الموبايل')} disabled={preview} maxLength={16} value={quick.phone}
                  onChange={(e) => onChange({ ...quick, phone: onlyPhone(e.target.value, 16) })} />
              </div>
            )}
            {err && <p className="err" role="alert">{err}</p>}
            {note && <p className="small" role="status">{note}</p>}
            {waiting > 0 && <p className="small muted" role="status">{tr('مستني النت: {n} بيع على الجهاز ده.', { n: waiting })}</p>}
            <button type="button" className="btn lg" disabled={preview || busy || !quick.amount} onClick={() => onSell()}><Icon name="check" size={20} />{tr('تسجيل عملية البيع')}</button>
            <button type="button" disabled={preview} className="link-btn small" style={{ justifySelf: 'center' }} onClick={() => onDetailed()}>{tr('إضافة تفاصيل الفاتورة عند الحاجة')}</button>
          </div>
  );
}
