'use client';
import { useT } from '@/lib/prefs-context';
import { Loading, softFail, useDraft } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { cairoDay, fmtTime } from '../pos-lib';
import { askConfirm, askText } from '@/components/Dialogs';
import { attachExpensePhoto } from '../AccExtras';
import { LEDGER_KIND, downloadCsv, fmt, num, toCsv, type Overview } from '../acc-lib';
import { cashId, AccountPick } from './shared';

// ============================================================ الخزنة: balances, transfer, ledger
type LedgerRow = { id: string; at: string; kind: string; amount: number; note: string; from: string | null; to: string | null; voided_at: string | null; by: string | null };

export function Money({ shopId, o, d, onChange }: { shopId: string; o: Overview; d: number; onChange: () => void }) {
  const t = useT();
  const live = o.accounts.filter((a) => a.active);
  const [from, setFrom] = useState(cashId(o));
  const [to, setTo] = useState(live.find((a) => a.id !== cashId(o))?.id ?? '');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [acc, setAcc] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const today = cairoDay();
  const monthStart = today.slice(0, 8) + '01';
  const loadRows = useCallback(() => call<LedgerRow[]>('acc_ledger_list', { p_shop: shopId, p_from: monthStart, p_to: today, p_account: acc || null }).then(setRows).catch(softFail(setRows, [])), [shopId, monthStart, today, acc]);
  useEffect(() => { void loadRows(); }, [loadRows]);
  const transfer = async () => {
    setMsg(null);
    try { await call('acc_transfer', { p_shop: shopId, p_from: from, p_to: to, p_amount: num(amount), p_note: note }); setAmount(''); setNote(''); setMsg({ ok: true, t: t('اتحوّل.') }); onChange(); void loadRows(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const voidRow = async (r: LedgerRow) => {
    if (!(await askConfirm(t('تلغي الحركة دي؟ هتفضل متسجلة إنها اتلغت.')))) return;
    try { await call('acc_void', { p_row: r.id, p_reason: 'اتلغت' }); onChange(); void loadRows(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const total = live.reduce((a, x) => a + Number(x.balance ?? 0), 0);
  return (
    <div className="grid gap-3">
      <div className="acc-accounts">
        {live.map((a) => (
          <button key={a.id} className={`kpi acc-card${acc === a.id ? ' on' : ''}`} onClick={() => setAcc(acc === a.id ? '' : a.id)}>
            <Icon name={a.kind === 'cash' ? 'cash' : a.kind === 'bank' ? 'bank' : 'wallet'} size={20} />
            <b className="num">{fmt(a.balance, d)}</b><span>{t(a.name)}</span>
          </button>
        ))}
      </div>
      <span className="muted small">{t('إجمالي الفلوس:')} <b className="num">{fmt(total, d)}</b> {t('جنيه')}</span>
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="share" size={18} />{t('تحويل بين الحسابات')}</h3>
        <div className="two-inputs"><AccountPick accounts={o.accounts} value={from} onChange={setFrom} /><AccountPick accounts={o.accounts} value={to} onChange={setTo} label={t('لحساب')} /></div>
        <div className="two-inputs">
          <input className="input num" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={t('المبلغ')} aria-label={t('المبلغ')} />
          <input className="input" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('ملاحظة (اختياري)')} aria-label={t('ملاحظة (اختياري)')} />
        </div>
        <button className="btn" onClick={transfer}>{t('حوّل')}</button>
        {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      </section>
      <div className="between"><h3 className="desk-h"><Icon name="ticket" size={18} />{t('حركة الشهر')}{acc ? ` · ${o.accounts.find((a) => a.id === acc)?.name}` : ''}</h3>
        {rows && rows.length > 0 && <button className="btn sm ghost" onClick={() => downloadCsv(`ehlaqly-ledger-${today}.csv`, toCsv(rows.map((r) => ({ ...r, kind: LEDGER_KIND[r.kind] ?? r.kind, voided: r.voided_at ? 'ملغية' : '' })),
          [{ key: 'at', label: t('الوقت') }, { key: 'kind', label: t('النوع') }, { key: 'amount', label: t('المبلغ') }, { key: 'from', label: t('من') }, { key: 'to', label: t('إلى') }, { key: 'note', label: t('ملاحظة') }, { key: 'by', label: t('بواسطة') }, { key: 'voided', label: t('الحالة') }]))}><Icon name="external" size={16} />CSV</button>}</div>
      {!rows ? <Loading /> : !rows.length ? <div className="empty">{t('مفيش حركة الشهر ده.')}</div> : rows.slice(0, 100).map((r) => {
        const inn = acc ? r.to === o.accounts.find((a) => a.id === acc)?.name : !r.from;
        return (
          <div key={r.id} className={`qitem${r.voided_at ? ' voided' : ''}`}>
            <div className="qmain"><b>{LEDGER_KIND[r.kind] ?? r.kind}{r.note ? ` · ${r.note}` : ''}</b>{fmtTime(r.at)} · {r.from ?? '—'} ← {r.to ?? '—'}{r.by ? ` · ${r.by}` : ''}</div>
            <b className={`num ${inn ? 'pos-in' : 'pos-out'}`}>{r.voided_at ? t('ملغية') : fmt(r.amount, d)}</b>
            {!r.voided_at && ['transfer', 'opening', 'adjust'].includes(r.kind) && <button className="icon-btn" aria-label={t('الغي')} onClick={() => voidRow(r)}><Icon name="x" size={16} /></button>}
          </div>
        );
      })}
    </div>
  );
}

// ============================================================ المصاريف
type Expense = { id: string; day: string; category: string; category_name: string; amount: number; note: string; account_name: string | null;
  review_pending?: boolean; attachment_url?: string | null };

export function Expenses({ shopId, o, d, onChange }: { shopId: string; o: Overview; d: number; onChange: () => void }) {
  const t = useT();
  const cats = o.categories.filter((c) => c.active);
  const [cat, setCat] = useState(cats[0]?.key ?? 'other');
  const [amount, setAmount] = useDraft(`acc-expense-amount:${shopId}`, '');   // R6.4
  const [note, setNote] = useDraft(`acc-expense-note:${shopId}`, '');
  const [account, setAccount] = useState(cashId(o));
  const [monthly, setMonthly] = useState(false);
  const [day, setDay] = useState('1');
  const [list, setList] = useState<Expense[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const today = cairoDay();
  const from = today.slice(0, 8) + '01';
  const load = useCallback(() => call<Expense[]>('shop_expenses_list', { p_shop: shopId, p_from: from, p_to: today }).then(setList).catch(softFail(setList, [])), [shopId, from, today]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => {
    setMsg(null);
    try {
      if (monthly) await call('acc_recurring_save', { p_shop: shopId, p_id: null, p_category: cat, p_amount: Math.round(num(amount)), p_day: Number(day), p_account: account, p_note: note });
      else await call('acc_expense_add', { p_shop: shopId, p_category: cat, p_amount: Math.round(num(amount)), p_account: account, p_note: note });
      setAmount(''); setNote(''); setMsg({ ok: true, t: monthly ? t('اتسجل مصروف شهري. هينزل لوحده كل شهر.') : t('اتسجل.') }); onChange(); void load();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const remove = async (e: Expense) => {
    if (!(await askConfirm(t('تلغي المصروف ده؟')))) return;
    try { await call('shop_expense_delete', { p_expense: e.id }); onChange(); void load(); } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
  };
  const toggleRec = async (r: NonNullable<Overview['recurring']>[number]) => {
    try { await call('acc_recurring_save', { p_shop: shopId, p_id: r.id, p_category: r.category, p_amount: r.amount, p_day: r.day, p_account: r.account_id, p_note: r.note, p_active: !r.active }); onChange(); }
    catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
  };
  const review = async (e: Expense) => {
    const v = await askText(t('راجع «{category_name}»: المبلغ {amount}. سيبه فاضي لو صح، أو اكتب المبلغ الصح.', { category_name: e.category_name, amount: e.amount }), { ok: t('أكّد') });
    if (v === null) return;
    try { await call('acc_expense_review', { p_expense: e.id, p_amount: Math.round(num(v)) || null }); onChange(); void load(); } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
  };
  const attach = async (e: Expense, f: File | undefined) => {
    if (!f) return;
    try { await attachExpensePhoto(shopId, e.id, f); setMsg({ ok: true, t: t('صورة الفاتورة اتحفظت.') }); void load(); } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
  };
  const sum = (list ?? []).reduce((a, e) => a + Number(e.amount), 0);
  const catName = (k: string) => o.categories.find((c) => c.key === k)?.name ?? k;
  return (
    <div className="grid gap-3">
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="plus" size={18} />{t('مصروف جديد')}</h3>
        <div className="chips">{cats.map((c) => <button key={c.key} className={`chip${cat === c.key ? ' on' : ''}`} onClick={() => setCat(c.key)}>{t(c.name)}</button>)}</div>
        <div className="two-inputs">
          <input className="input num" dir="ltr" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={t('المبلغ')} aria-label={t('المبلغ')} />
          <AccountPick accounts={o.accounts} value={account} onChange={setAccount} label={t('اتدفع من')} />
        </div>
        <input className="input" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('ملاحظة (اختياري)')} aria-label={t('ملاحظة (اختياري)')} />
        <label className="opt-row"><input type="checkbox" checked={monthly} onChange={() => setMonthly(!monthly)} />
          <span><b>{t('بيتكرر كل شهر')}</b><span className="muted small">{t('زي الإيجار: بينزل لوحده في اليوم ده من كل شهر.')}</span></span></label>
        {monthly && <label className="field"><span className="small muted">{t('يوم كام في الشهر؟')}</span>
          <select className="input" value={day} onChange={(e) => setDay(e.target.value)}>{Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select></label>}
        <button className="btn" disabled={!amount} onClick={add}>{t('سجّل')}</button>
        {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      </section>
      {(o.recurring ?? []).length > 0 && (
        <section className="card grid gap-2">
          <h3 className="desk-h"><Icon name="clock" size={18} />{t('مصاريف شهرية')}</h3>
          {o.recurring!.map((r) => (
            <div key={r.id} className="between"><span>{catName(r.category)} {t('· يوم')} {r.day}{r.note ? ` · ${r.note}` : ''}</span>
              <span className="row"><b className="num">{fmt(r.amount, d)}</b><button className={`chip${r.active ? ' on' : ''}`} onClick={() => toggleRec(r)}>{r.active ? t('شغّال') : t('واقف')}</button></span></div>
          ))}
        </section>
      )}
      <div className="between"><h3 className="desk-h"><Icon name="receipt" size={18} />{t('مصاريف الشهر ده')}</h3><b className="num">{fmt(sum, d)}</b></div>
      {!list ? <Loading /> : !list.length ? <div className="empty">{t('مفيش مصاريف الشهر ده.')}</div> : list.map((e) => (
        <div key={e.id} className="qitem">
          <div className="qmain"><b>{e.category_name}{e.note ? ` · ${e.note}` : ''}</b>{e.day}{e.account_name ? ` · ${e.account_name}` : ''}
            {e.review_pending && <button className="chip on" onClick={() => void review(e)}>{t('مستني مراجعتك')}</button>}
            {e.attachment_url ? <a className="link-btn small" href={e.attachment_url} target="_blank" rel="noopener noreferrer">{t('صورة الفاتورة')}</a>
              : <label className="link-btn small">{t('ضيف صورة الفاتورة')}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(x) => void attach(e, x.target.files?.[0])} /></label>}</div>
          <b className="num pos-out">{fmt(e.amount, d)}</b>
          <button className="icon-btn" aria-label={t('الغي')} onClick={() => remove(e)}><Icon name="x" size={16} /></button>
        </div>
      ))}
    </div>
  );
}
