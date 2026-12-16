'use client';
import { useT } from '@/lib/prefs-context';
import { fmtCode } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { Loading, UNDO_MS } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { sourceLabel } from '@/lib/receipt-source';
import { useReceiptHeader, useReceiptNote, useReceiptSettings } from './Customize';
import { useShopLogoUrl } from './shop-logo';
import { SPLIT_PAYS, cairoDay, fmtTime, invoiceText, price as money, n, payLabel, saleKey, type Invoice, type InvoiceLine } from './pos-lib';
import { askText } from '@/components/Dialogs';

/** One invoice: shop name, number, time, customer, lines, discount, total and payment. Print, share or cancel it. */
export function InvoiceView({ r, onClose, closeLabel = 'بيعة جديدة', fresh, onVoided, preview = false }: {
  r: Invoice; onClose: () => void; closeLabel?: string; fresh?: boolean; onVoided?: (r: Invoice) => void; preview?: boolean;
}) {
  const tr = useT();
  const [err, setErr] = useState<string | null>(null);
  const note = useReceiptNote();
  const head = useReceiptHeader();
  const logo = useShopLogoUrl();   // the shop's logo on top of the invoice (R8.5)
  const look = useReceiptSettings();
  const [prints, setPrints] = useState<number | null>(null);
  // R15.4 every print or PDF is logged; the second one on says it is a copy
  const printIt = async (as: 'print' | 'pdf') => {
    if (!preview) try { setPrints(await call<number>('pos_print_log', { p_receipt: cur.id, p_kind: as })); } catch { /* print anyway */ }
    const t = document.title;
    if (as === 'pdf') document.title = `فاتورة-${cur.no}`;   // the browser's «Save as PDF» file name
    window.print();
    document.title = t;
  };
  const [cur, setCur] = useState(r);
  const [mode, setMode] = useState<'view' | 'return' | 'edit'>('view');
  useEffect(() => { setCur(r); setMode('view'); }, [r]);
  const text = invoiceText(cur, tr(sourceLabel(cur.source, cur.source_kind)));
  const wa = cur.customer_phone
    ? `https://wa.me/${cur.customer_phone.startsWith('+') ? cur.customer_phone.slice(1) : '2' + cur.customer_phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: tr('فاتورة #{no}', { no: cur.no }), text }); return; } catch { /* closed */ } }
    window.open(wa, '_blank', 'noopener');
  };
  // decision 39: a fresh sale can be taken back for a few seconds (a void with the reason «تراجع», so it stays on the audit log)
  const [undoable, setUndoable] = useState(!!fresh);
  useEffect(() => { if (!undoable) return; const id = setTimeout(() => setUndoable(false), UNDO_MS); return () => clearTimeout(id); }, [undoable]);
  const undo = async () => {
    setUndoable(false);
    try { const v = await call<Invoice>('pos_void', { p_receipt: cur.id, p_reason: 'تراجع' }); const nv = { ...cur, ...v }; setCur(nv); onVoided?.(nv); }
    catch (e) { setErr((e as Error).message); }
  };
  const voidIt = async () => {
    const why = await askText(tr('ليه هتلغي الفاتورة؟ (اختياري)'), { ok: tr('الغي الفاتورة') });
    if (why === null) return;
    try { const v = await call<Invoice>('pos_void', { p_receipt: cur.id, p_reason: why }); const nv = { ...cur, ...v }; setCur(nv); onVoided?.(nv); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="grid gap-3">
      {fresh && !cur.voided_at && <p className="note ok"><Icon name="check" size={18} /><span className="flex-1">{cur.repeat ? tr('البيعة دي اتسجلت قبل كده.') : tr('اتدفع واتسجلت الفاتورة.')}</span>
        {undoable && !cur.repeat && <button type="button" className="btn sm ghost" onClick={() => void undo()}>{tr('تراجع')}</button>}</p>}
      {cur.voided_at && <p className="note busy"><Icon name="x" size={18} /><span>{tr('الفاتورة دي اتلغت')}{cur.void_reason ? `: ${cur.void_reason}` : ''}.</span></p>}
      <article className={`receipt paper-${look.paper}${cur.voided_at ? ' voided' : ''}`} id="print-receipt">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <header>{logo && <img src={logo} alt="" className="receipt-logo" />}<b>{cur.shop_name ?? tr('فاتورة')}</b>{cur.shop_code != null && <span className="small">{tr('كود المحل {code}', { code: fmtCode(cur.shop_code) })}</span>}{(look.address || cur.shop_area) && <span className="small muted">{look.address || cur.shop_area}</span>}{head && <span className="small">{head}</span>}</header>
        <div className="between small"><span>{cur.kind === 'return' ? tr('مرتجع رقم') : tr('فاتورة رقم')} <b className="num">#{cur.no}</b></span><span className="muted">{fmtTime(cur.created_at)}</span></div>
        {(cur.kind === 'return' || cur.replaces) && cur.note && <div className="small">{tr(cur.note)}</div>}
        {(cur.customer_name || cur.customer_phone) && <div className="small">{tr('الزبون:')} {cur.customer_name || '—'} {cur.customer_phone && <span className="num" dir="ltr">{cur.customer_phone}</span>}</div>}
        <div className="small muted">{tr(sourceLabel(cur.source, cur.source_kind))}{cur.barber ? tr(' · الحلاق: {barber}', { barber: cur.barber }) : ''}</div>
        <hr />
        {cur.items.map((i, k) => {
          const q = i.qty ?? 1;
          return (
            <div key={k} className="inv-line">
              <span>{tr(i.name)}{q > 1 && <span className="muted num"> × {n(q)}</span>}
                {i.worker && <span className="muted small"> · {i.worker}</span>}
                {i.disc ? <span className="muted small"> {tr('· خصم')} {money(i.disc)}{i.free_reason ? ` (${i.free_reason})` : ''}</span> : null}</span>
              <span className="num">{money(i.total ?? i.price * q)}</span>
            </div>
          );
        })}
        {cur.discount > 0 && <><hr /><div className="between muted"><span>{tr('قبل الخصم')}</span><span className="num">{money(cur.total + cur.discount)}</span></div>
          <div className="between muted"><span>{tr('خصم')}</span><span className="num">- {money(cur.discount)}</span></div></>}
        <hr />
        <div className="between receipt-total"><b>{tr('الإجمالي')}</b><b className="num">{n(cur.total)} {tr('جنيه')}</b></div>
        <div className="between small"><span>{tr('الدفع')}</span><b>{cur.pay_label || payLabel(cur.pay_method)}</b></div>
        {(cur.tip ?? 0) > 0 && <div className="between small muted"><span>{tr('بقشيش (برا الحساب)')}</span><span className="num">{money(cur.tip ?? 0)}</span></div>}
        {cur.payments?.map((x) => <div key={x.method} className="between small muted"><span>{payLabel(x.method)}</span><span className="num">{money(x.amount)}</span></div>)}
        {cur.pay_method === 'credit' && <div className="between small"><span>{tr('الآجل')}</span><b>{cur.credit_paid_at ? tr('اتحصّل') : tr('لسه عليه')}</b></div>}
        {prints != null && prints > 1 && <div className="small muted">{tr('نسخة رقم')} {n(prints)}</div>}
        <footer className="small muted">{note || look.footer || tr('شكرًا لزيارتك')} {tr('· احلقلي')}</footer>
      </article>
      {cur.promo && <div className="between small muted no-print"><span>{tr('كود الخصم')}</span><span dir="ltr">{cur.promo}</span></div>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two">
        <button className="btn ghost" onClick={share}><Icon name="share" size={20} />{tr('ابعتها')}</button>
        <button className="btn ghost" onClick={() => void printIt('print')}><Icon name="print" size={20} />{tr('اطبع')}</button>
      </div>
      <button className="btn ghost sm" onClick={() => void printIt('pdf')}><Icon name="external" size={16} />{tr('PDF (احفظها من شاشة الطباعة)')}</button>
      {!preview && <button className="btn lg" onClick={onClose}><Icon name={(closeLabel === 'بيعة جديدة' || closeLabel === tr('بيعة جديدة')) ? 'plus' : 'arrowBack'} size={22} />{closeLabel}</button>}
      {!preview && !cur.voided_at && cur.kind !== 'return' && mode === 'view' && (
        <div className="actions two">
          <button className="btn ghost sm" onClick={() => setMode('return')}><Icon name="arrowBack" size={16} />{tr('مرتجع')}</button>
          <button className="btn ghost sm" onClick={() => setMode('edit')}><Icon name="edit" size={16} />{tr('تعديل')}</button>
        </div>
      )}
      {mode === 'return' && <ReturnBox r={cur} onDone={(x) => { setMode('view'); setCur(x); }} onCancel={() => setMode('view')} />}
      {mode === 'edit' && <EditBox r={cur} onDone={(x) => { setMode('view'); setCur(x); onVoided?.(x); }} onCancel={() => setMode('view')} />}
      {!preview && !cur.voided_at && mode === 'view' && <button className="btn ghost danger sm" style={{ justifySelf: 'center' }} onClick={voidIt}><Icon name="x" size={16} />{tr('الغي الفاتورة')}</button>}
    </div>
  );
}

const REFUND_PAYS = ['cash', 'card', 'wallet', 'other'] as const;

/** «مرتجع» (R15.7): pick how many of each line come back and whether they go back to stock. */
function ReturnBox({ r, onDone, onCancel }: { r: Invoice; onDone: (x: Invoice) => void; onCancel: () => void }) {
  const t = useT();
  const [qty, setQty] = useState<Record<number, number>>({});
  const [good, setGood] = useState<Record<number, boolean>>({});
  const [pay, setPay] = useState<string>(REFUND_PAYS.includes(r.pay_method as typeof REFUND_PAYS[number]) ? r.pay_method : 'cash');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setErr(null);
    const lines = Object.entries(qty).filter(([, q]) => q > 0).map(([i, q]) => ({ i: Number(i), qty: q, restock: good[Number(i)] ?? true }));
    try { onDone(await call<Invoice>('pos_return', { p_receipt: r.id, p_lines: lines, p_pay: pay, p_reason: why })); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const stockLine = (l: InvoiceLine) => l.kind === 'product' || l.kind === 'drink';
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="arrowBack" size={20} />{t('مرتجع من فاتورة #')}{n(r.no)}</h3>
      {r.items.map((l, i) => {
        const max = l.qty ?? 1; const q = qty[i] ?? 0;
        return (
          <div key={i} className="grid gap-1">
            <div className="between"><span>{t(l.name)} <span className="muted small num">{t('(اتباع')} {n(max)})</span></span>
              <span className="qty">
                <button aria-label={t('أقل')} disabled={q === 0} onClick={() => setQty((x) => ({ ...x, [i]: q - 1 }))}><Icon name="minus" size={16} /></button>
                <b className="num">{n(q)}</b>
                <button aria-label={t('زيادة')} disabled={q >= max} onClick={() => setQty((x) => ({ ...x, [i]: q + 1 }))}><Icon name="plus" size={16} /></button>
              </span></div>
            {stockLine(l) && q > 0 && (
              <label className="row small"><input type="checkbox" checked={good[i] ?? true} onChange={(e) => setGood((x) => ({ ...x, [i]: e.target.checked }))} />
                {t('سليم ويرجع المخزن')}</label>
            )}
          </div>
        );
      })}
      <div className="chips" role="radiogroup" aria-label={t('ترجّع الفلوس بـ')}>
        {REFUND_PAYS.map((m) => <button key={m} type="button" role="radio" aria-checked={pay === m} className={`chip${pay === m ? ' on' : ''}`} onClick={() => setPay(m)}>{payLabel(m)}</button>)}
      </div>
      <input className="input" value={why} maxLength={150} onChange={(e) => setWhy(e.target.value)} placeholder={t('سبب المرتجع')} aria-label={t('سبب المرتجع')} />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two">
        <button className="btn ghost" onClick={onCancel}>{t('رجوع')}</button>
        <button className="btn" disabled={busy || !Object.values(qty).some((q) => q > 0)} onClick={() => void send()}>{busy ? '...' : t('سجّل المرتجع')}</button>
      </div>
    </section>
  );
}

/** «تعديل» (R15.6): change quantities, the discount or the payment; the original is kept, voided with the reason. */
function EditBox({ r, onDone, onCancel }: { r: Invoice; onDone: (x: Invoice) => void; onCancel: () => void }) {
  const t = useT();
  const [qty, setQty] = useState<number[]>(r.items.map((l) => l.qty ?? 1));
  const [disc, setDisc] = useState(String(r.discount));
  const [pay, setPay] = useState<string>(r.pay_method === 'split' ? 'cash' : r.pay_method);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [key] = useState(saleKey);
  const lines = r.items.map((l, i) => ({ l, q: qty[i] })).filter((x) => x.q > 0).map(({ l, q }) =>
    l.kind === 'product' || l.kind === 'drink' ? { kind: l.kind, item_id: l.item_id, qty: q }
      : l.kind === 'custom' ? { kind: 'custom', name: l.name, price: l.price, qty: q }
        : { kind: 'service', key: l.key, qty: q });
  const send = async () => {
    setBusy(true); setErr(null);
    try { onDone(await call<Invoice>('pos_edit', { p_receipt: r.id, p_key: key, p_lines: lines, p_discount: Number(disc || 0), p_pay: pay, p_reason: why })); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="edit" size={20} />{t('تعديل فاتورة #')}{n(r.no)}</h3>
      <span className="small muted">{t('الفاتورة دي هتتلغي بالسبب وتفضل محفوظة، وهتطلع فاتورة جديدة بدلها.')}</span>
      {r.items.map((l, i) => (
        <div key={i} className="between"><span>{t(l.name)}</span>
          <span className="qty">
            <button aria-label={t('أقل')} disabled={qty[i] === 0} onClick={() => setQty((x) => x.map((v, k) => (k === i ? v - 1 : v)))}><Icon name="minus" size={16} /></button>
            <b className="num">{n(qty[i])}</b>
            <button aria-label={t('زيادة')} disabled={qty[i] >= 99} onClick={() => setQty((x) => x.map((v, k) => (k === i ? v + 1 : v)))}><Icon name="plus" size={16} /></button>
          </span></div>
      ))}
      <label className="between small"><span>{t('خصم (جنيه)')}</span>
        <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 110 }} value={disc} onChange={(e) => setDisc(e.target.value.replace(/[^\d]/g, '').slice(0, 6))} aria-label={t('خصم بالجنيه')} /></label>
      <div className="chips" role="radiogroup" aria-label={t('الدفع')}>
        {[...SPLIT_PAYS, ...(r.pay_method === 'credit' ? ['credit'] : [])].map((m) => <button key={m} type="button" role="radio" aria-checked={pay === m} className={`chip${pay === m ? ' on' : ''}`} onClick={() => setPay(m)}>{payLabel(m)}</button>)}
      </div>
      <input className="input" value={why} maxLength={150} onChange={(e) => setWhy(e.target.value)} placeholder={t('سبب التعديل')} aria-label={t('سبب التعديل')} />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two">
        <button className="btn ghost" onClick={onCancel}>{t('رجوع')}</button>
        <button className="btn" disabled={busy || !lines.length} onClick={() => void send()}>{busy ? '...' : t('احفظ التعديل')}</button>
      </div>
    </section>
  );
}

/** الفواتير: every invoice by day, search by name / phone / number, open one. */
export function Invoices({ shopId }: { shopId: string }) {
  const tr = useT();
  const [day, setDay] = useState(cairoDay());
  const [q, setQ] = useState('');
  const [list, setList] = useState<Invoice[] | null>(null);
  const [open, setOpen] = useState<Invoice | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [batch, setBatch] = useState(false);
  const load = useCallback(() => {
    setErr(null);
    return call<Invoice[]>('shop_invoices', { p_shop: shopId, p_from: day, p_to: day, p_q: q }).then(setList).catch((e) => setErr((e as Error).message));
  }, [shopId, day, q]);
  useEffect(() => { const t = setTimeout(() => void load(), q ? 300 : 0); return () => clearTimeout(t); }, [load, q]);
  const openOne = async (r: Invoice) => setOpen(await call<Invoice>('shop_invoice', { p_receipt: r.id }).catch(() => r));
  if (open) return <InvoiceView r={open} closeLabel={tr('رجوع للفواتير')} onClose={() => { setOpen(null); void load(); }} />;
  const live = (list ?? []).filter((r) => !r.voided_at);
  return (
    <div className="grid gap-3">
      <h2 className="desk-h"><Icon name="receipt" size={22} />{tr('الفواتير')}</h2>
      <div className="two-inputs">
        <input className="input num" type="date" value={day} max={cairoDay()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label={tr('اليوم')} />
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('دوّر: اسم، رقم موبايل، أو رقم فاتورة')} aria-label={tr('دوّر: اسم، رقم موبايل، أو رقم فاتورة')} />
      </div>
      {err && <p className="err">{err}</p>}
      {list && list.length > 0 && <button className="btn ghost sm no-print" onClick={() => setBatch(true)}><Icon name="print" size={16} />{tr('اطبع أو PDF لفواتير اليوم كلها')}</button>}
      {batch && list && <BatchPrint list={list} onDone={() => setBatch(false)} />}
      {list && <div className="kpi-row">
        <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(live.length)}</b><span>{tr('فاتورة')}</span></div>
        <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(live.reduce((a, r) => a + r.total, 0))}</b><span>{tr('جنيه')}</span></div>
      </div>}
      {!list ? <Loading /> : !list.length ? <div className="empty-ico"><Icon name="receipt" size={40} /><span>{tr('مفيش فواتير في اليوم ده.')}</span></div> : list.map((r) => (
        <button key={r.id} className={`qitem receipt-row${r.voided_at ? ' voided' : ''}`} onClick={() => openOne(r)}>
          <span className="qno num">#{r.no}</span>
          <div className="qmain"><b>{r.customer_name || tr('زبون')}</b>{r.items.map((i) => i.name + ((i.qty ?? 1) > 1 ? ` ×${i.qty}` : '')).join(' + ')} · {payLabel(r.pay_method)}</div>
          <b className="num">{r.voided_at ? tr('ملغية') : money(r.total)}</b>
        </button>
      ))}
    </div>
  );
}

/** R15.4 all the day's invoices in one print (or PDF from the print screen), one per page. */
function BatchPrint({ list, onDone }: { list: Invoice[]; onDone: () => void }) {
  const tr = useT();
  const look = useReceiptSettings();
  useEffect(() => {
    const t = document.title; document.title = 'فواتير';
    const h = setTimeout(() => { window.print(); document.title = t; onDone(); }, 100);
    return () => clearTimeout(h);
  }, [onDone]);
  return (
    <div id="print-batch" aria-hidden="true">
      {list.map((r) => (
        <article key={r.id} className={`receipt paper-${look.paper}${r.voided_at ? ' voided' : ''}`}>
          <header><b>{r.shop_name ?? tr('فاتورة')}</b>{r.shop_code != null && <span className="small">{tr('كود المحل {code}', { code: fmtCode(r.shop_code) })}</span>}{look.address && <span className="small">{look.address}</span>}</header>
          <div className="between small"><span>{r.kind === 'return' ? tr('مرتجع') : tr('فاتورة')} #{r.no}</span><span>{fmtTime(r.created_at)}</span></div>
          <div className="small muted">{tr(sourceLabel(r.source, r.source_kind))}</div>
          {r.items.map((i, k) => <div key={k} className="inv-line"><span>{tr(i.name)}{(i.qty ?? 1) !== 1 ? ` × ${i.qty}` : ''}</span><span className="num">{money(i.total ?? i.price)}</span></div>)}
          {r.discount > 0 && <div className="between muted"><span>{tr('خصم')}</span><span className="num">- {money(r.discount)}</span></div>}
          <div className="between receipt-total"><b>{tr('الإجمالي')}</b><b className="num">{n(r.total)}</b></div>
          {r.voided_at && <div className="small">{tr('ملغية')}</div>}
          <footer className="small">{look.footer || tr('شكرًا لزيارتك')}</footer>
        </article>
      ))}
    </div>
  );
}
