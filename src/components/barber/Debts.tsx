'use client';
import { useT } from '@/lib/prefs-context';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { num } from './acc-lib';
import { fmtTime, money, n, payLabel, SPLIT_PAYS } from './pos-lib';

type Inv = { id: string; no: number; total: number; paid: number; left: number; at: string; payments: { amount: number; method: string; at: string }[] };
type Debt = { id: string; name: string; phone: string | null; owed: number; invoices: Inv[] };
type Debts = { total: number; limit: number; customers: Debt[] };

/**
 * «الآجل» (master plan R14.8, R7.3, Ehlaqly 2.0 decision 37): who owes the shop and for which invoices. Each
 * invoice is collected in full or in parts (pos_collect with an amount); each part enters the account of the
 * method picked. The owner sets the limit per customer here (0 = credit off).
 */
export default function DebtsPanel({ shopId, owner }: { shopId: string; owner: boolean }) {
  const t = useT();
  const [d, setD] = useState<Debts | null>(null);
  const [limit, setLimit] = useState('');
  const [method, setMethod] = useState<string>('cash');
  const [busy, setBusy] = useState(false);
  const [part, setPart] = useState<{ id: string; v: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    try { const x = await call<Debts>('shop_debts', { p_shop: shopId }); setD(x); setLimit(String(x.limit)); } catch { setD(null); }
  }, [shopId]);
  useEffect(() => { void load(); }, [load]);
  if (!d || (!owner && d.limit === 0 && d.total === 0)) return null;

  /** amount null = all that is left on the invoice. */
  const collect = async (i: Inv, amount: number | null) => {
    if (amount !== null && (!Number.isInteger(amount) || amount < 1 || amount > i.left)) {
      setMsg({ ok: false, t: t('المبلغ من {v1} لـ {v0}.', { v0: money(i.left), v1: 1 }) }); return;
    }
    setBusy(true); setMsg(null);
    try {
      await call('pos_collect', { p_receipt: i.id, p_pay: method, p_amount: amount });
      setMsg({ ok: true, t: amount === null || amount === i.left ? t('اتحصّلت فاتورة #{v0}.', { v0: n(i.no) })
        : t('اندفع {v0} من فاتورة #{v1}، وفاضل {v2}.', { v0: money(amount), v1: n(i.no), v2: money(i.left - amount) }) });
      setPart(null); await load();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  const saveLimit = async () => {
    setBusy(true); setMsg(null);
    try { await call('acc_set_credit_limit', { p_shop: shopId, p_limit: Number(limit || 0) }); setMsg({ ok: true, t: t('اتحفظ ✓') }); await load(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };

  return (
    <section className="card grid gap-2">
      <div className="between"><h2 className="desk-h"><Icon name="clock" size={22} />{t('الآجل')}</h2><b className="num">{money(d.total)}</b></div>
      {owner && (
        <label className="between small"><span>{t('أقصى آجل على الزبون الواحد (0 = مقفول)')}</span>
          <span className="row"><input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 110 }} value={limit}
            onChange={(e) => setLimit(e.target.value.replace(/[^\d]/g, '').slice(0, 7))} aria-label={t('أقصى آجل على الزبون الواحد')} />
            <button type="button" className="btn sm" style={{ width: 'auto' }} disabled={busy || limit === String(d.limit)} onClick={() => void saveLimit()}>{t('احفظ')}</button></span>
        </label>
      )}
      {d.customers.length === 0 ? <span className="small muted">{t('مفيش حد عليه فلوس.')}</span> : (
        <>
          <div className="chips" role="radiogroup" aria-label={t('التحصيل بـ')}>
            {SPLIT_PAYS.map((m) => <button key={m} type="button" role="radio" aria-checked={method === m} className={`chip${method === m ? ' on' : ''}`} onClick={() => setMethod(m)}>{payLabel(m)}</button>)}
          </div>
          {d.customers.map((c) => (
            <div key={c.id} className="grid gap-1">
              <div className="between"><b>{c.name || t('زبون')}{c.phone ? <span className="num small muted" dir="ltr"> {c.phone}</span> : null}</b><b className="num">{money(c.owed)}</b></div>
              {c.invoices.map((i) => (
                <div key={i.id} className="grid gap-1 small">
                  <div className="between">
                    <span className="num">#{n(i.no)} · {fmtTime(i.at)} · {money(i.total)}
                      {i.paid > 0 && <span className="muted"> · {t('اندفع {v0} · فاضل {v1}', { v0: money(i.paid), v1: money(i.left) })}</span>}</span>
                    <span className="row">
                      <button type="button" className="btn sm ghost" style={{ width: 'auto' }} disabled={busy}
                        onClick={() => setPart(part?.id === i.id ? null : { id: i.id, v: '' })}>{t('جزء')}</button>
                      <button type="button" className="btn sm ghost" style={{ width: 'auto' }} disabled={busy} onClick={() => void collect(i, null)}>
                        {i.paid > 0 ? t('حصّل الباقي') : t('حصّل')}</button>
                    </span>
                  </div>
                  {part?.id === i.id && (
                    <div className="row">
                      <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 110 }} value={part.v} autoFocus
                        placeholder={String(i.left)} aria-label={t('المبلغ اللي اندفع')}
                        onChange={(e) => setPart({ id: i.id, v: e.target.value.replace(/[^\d٠-٩]/g, '').slice(0, 7) })} />
                      <button type="button" className="btn sm" style={{ width: 'auto' }} disabled={busy || !part.v}
                        onClick={() => void collect(i, num(part.v))}>{t('سجّل الدفعة')}</button>
                    </div>
                  )}
                  {i.payments.length > 0 && (
                    <span className="muted num">{i.payments.map((p) => `${money(p.amount)} ${payLabel(p.method)} ${fmtTime(p.at)}`).join(' · ')}</span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </>
      )}
      {msg && <p className={`small ${msg.ok ? 'muted' : 'err'}`} role="status">{msg.t}</p>}
    </section>
  );
}
