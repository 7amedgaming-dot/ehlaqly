'use client';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { sourceLabel } from './ReceiptDesk';
import { useReceiptHeader, useReceiptNote, useReceiptSettings } from './Customize';
import { useShopLogoUrl } from './shop-logo';
import { SPLIT_PAYS, cairoDay, fmtTime, invoiceText, money, n, payLabel, saleKey, type Invoice, type InvoiceLine } from './pos-lib';
import { askText } from '@/components/Dialogs';

/** One invoice: shop name, number, time, customer, lines, discount, total and payment. Print, share or cancel it. */
export function InvoiceView({ r, onClose, closeLabel = 'بيعة جديدة', fresh, onVoided }: {
  r: Invoice; onClose: () => void; closeLabel?: string; fresh?: boolean; onVoided?: (r: Invoice) => void;
}) {
  const [err, setErr] = useState<string | null>(null);
  const note = useReceiptNote();
  const head = useReceiptHeader();
  const logo = useShopLogoUrl();   // the shop's logo on top of the invoice (R8.5)
  const look = useReceiptSettings();
  const [prints, setPrints] = useState<number | null>(null);
  // R15.4 every print or PDF is logged; the second one on says it is a copy
  const printIt = async (as: 'print' | 'pdf') => {
    try { setPrints(await call<number>('pos_print_log', { p_receipt: cur.id, p_kind: as })); } catch { /* print anyway */ }
    const t = document.title;
    if (as === 'pdf') document.title = `فاتورة-${cur.no}`;   // the browser's «Save as PDF» file name
    window.print();
    document.title = t;
  };
  const [cur, setCur] = useState(r);
  const [mode, setMode] = useState<'view' | 'return' | 'edit'>('view');
  useEffect(() => { setCur(r); setMode('view'); }, [r]);
  const text = invoiceText(cur);
  const wa = cur.customer_phone
    ? `https://wa.me/${cur.customer_phone.startsWith('+') ? cur.customer_phone.slice(1) : '2' + cur.customer_phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: `فاتورة #${cur.no}`, text }); return; } catch { /* closed */ } }
    window.open(wa, '_blank', 'noopener');
  };
  const voidIt = async () => {
    const why = await askText('ليه هتلغي الفاتورة؟ (اختياري)', { ok: 'الغي الفاتورة' });
    if (why === null) return;
    try { const v = await call<Invoice>('pos_void', { p_receipt: cur.id, p_reason: why }); const nv = { ...cur, ...v }; setCur(nv); onVoided?.(nv); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="grid gap-3">
      {fresh && !cur.voided_at && <p className="note ok"><Icon name="check" size={18} /><span>{cur.repeat ? 'البيعة دي اتسجلت قبل كده.' : 'اتدفع واتسجلت الفاتورة.'}</span></p>}
      {cur.voided_at && <p className="note busy"><Icon name="x" size={18} /><span>الفاتورة دي اتلغت{cur.void_reason ? `: ${cur.void_reason}` : ''}.</span></p>}
      <article className={`receipt paper-${look.paper}${cur.voided_at ? ' voided' : ''}`} id="print-receipt">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <header>{logo && <img src={logo} alt="" className="receipt-logo" />}<b>{cur.shop_name ?? 'فاتورة'}</b>{(look.address || cur.shop_area) && <span className="small muted">{look.address || cur.shop_area}</span>}{head && <span className="small">{head}</span>}</header>
        <div className="between small"><span>{cur.kind === 'return' ? 'مرتجع رقم' : 'فاتورة رقم'} <b className="num">#{cur.no}</b></span><span className="muted">{fmtTime(cur.created_at)}</span></div>
        {(cur.kind === 'return' || cur.replaces) && cur.note && <div className="small">{cur.note}</div>}
        {(cur.customer_name || cur.customer_phone) && <div className="small">الزبون: {cur.customer_name || '—'} {cur.customer_phone && <span className="num" dir="ltr">{cur.customer_phone}</span>}</div>}
        <div className="small muted">{sourceLabel(cur.source)}{cur.barber ? ` · الحلاق: ${cur.barber}` : ''}</div>
        <hr />
        {cur.items.map((i, k) => {
          const q = i.qty ?? 1;
          return (
            <div key={k} className="inv-line">
              <span>{i.name}{q > 1 && <span className="muted num"> × {n(q)}</span>}
                {i.worker && <span className="muted small"> · {i.worker}</span>}
                {i.disc ? <span className="muted small"> · خصم {money(i.disc)}{i.free_reason ? ` (${i.free_reason})` : ''}</span> : null}</span>
              <span className="num">{money(i.total ?? i.price * q)}</span>
            </div>
          );
        })}
        {cur.discount > 0 && <><hr /><div className="between muted"><span>قبل الخصم</span><span className="num">{money(cur.total + cur.discount)}</span></div>
          <div className="between muted"><span>خصم</span><span className="num">- {money(cur.discount)}</span></div></>}
        <hr />
        <div className="between receipt-total"><b>الإجمالي</b><b className="num">{n(cur.total)} جنيه</b></div>
        <div className="between small"><span>الدفع</span><b>{cur.pay_label || payLabel(cur.pay_method)}</b></div>
        {cur.promo && <div className="between small muted"><span>كود الخصم</span><span dir="ltr">{cur.promo}</span></div>}
        {(cur.tip ?? 0) > 0 && <div className="between small muted"><span>بقشيش (برا الحساب)</span><span className="num">{money(cur.tip ?? 0)}</span></div>}
        {cur.payments?.map((x) => <div key={x.method} className="between small muted"><span>{payLabel(x.method)}</span><span className="num">{money(x.amount)}</span></div>)}
        {cur.pay_method === 'credit' && <div className="between small"><span>الآجل</span><b>{cur.credit_paid_at ? 'اتحصّل' : 'لسه عليه'}</b></div>}
        {prints != null && prints > 1 && <div className="small muted">نسخة رقم {n(prints)}</div>}
        <footer className="small muted">{note || look.footer || 'شكرًا لزيارتك'} · احلقلي</footer>
      </article>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two">
        <button className="btn ghost" onClick={share}><Icon name="share" size={20} />ابعتها</button>
        <button className="btn ghost" onClick={() => void printIt('print')}><Icon name="print" size={20} />اطبع</button>
      </div>
      <button className="btn ghost sm" onClick={() => void printIt('pdf')}><Icon name="external" size={16} />PDF (احفظها من شاشة الطباعة)</button>
      <button className="btn lg" onClick={onClose}><Icon name={closeLabel === 'بيعة جديدة' ? 'plus' : 'arrowBack'} size={22} />{closeLabel}</button>
      {!cur.voided_at && cur.kind !== 'return' && mode === 'view' && (
        <div className="actions two">
          <button className="btn ghost sm" onClick={() => setMode('return')}><Icon name="arrowBack" size={16} />مرتجع</button>
          <button className="btn ghost sm" onClick={() => setMode('edit')}><Icon name="edit" size={16} />تعديل</button>
        </div>
      )}
      {mode === 'return' && <ReturnBox r={cur} onDone={(x) => { setMode('view'); setCur(x); }} onCancel={() => setMode('view')} />}
      {mode === 'edit' && <EditBox r={cur} onDone={(x) => { setMode('view'); setCur(x); onVoided?.(x); }} onCancel={() => setMode('view')} />}
      {!cur.voided_at && mode === 'view' && <button className="btn ghost danger sm" style={{ justifySelf: 'center' }} onClick={voidIt}><Icon name="x" size={16} />الغي الفاتورة</button>}
    </div>
  );
}

const REFUND_PAYS = ['cash', 'card', 'wallet', 'other'] as const;

/** «مرتجع» (R15.7): pick how many of each line come back and whether they go back to stock. */
function ReturnBox({ r, onDone, onCancel }: { r: Invoice; onDone: (x: Invoice) => void; onCancel: () => void }) {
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
      <h3 className="desk-h"><Icon name="arrowBack" size={20} />مرتجع من فاتورة #{n(r.no)}</h3>
      {r.items.map((l, i) => {
        const max = l.qty ?? 1; const q = qty[i] ?? 0;
        return (
          <div key={i} className="grid gap-1">
            <div className="between"><span>{l.name} <span className="muted small num">(اتباع {n(max)})</span></span>
              <span className="qty">
                <button aria-label="أقل" disabled={q === 0} onClick={() => setQty((x) => ({ ...x, [i]: q - 1 }))}><Icon name="minus" size={16} /></button>
                <b className="num">{n(q)}</b>
                <button aria-label="زيادة" disabled={q >= max} onClick={() => setQty((x) => ({ ...x, [i]: q + 1 }))}><Icon name="plus" size={16} /></button>
              </span></div>
            {stockLine(l) && q > 0 && (
              <label className="row small"><input type="checkbox" checked={good[i] ?? true} onChange={(e) => setGood((x) => ({ ...x, [i]: e.target.checked }))} />
                سليم ويرجع المخزن</label>
            )}
          </div>
        );
      })}
      <div className="chips" role="radiogroup" aria-label="ترجّع الفلوس بـ">
        {REFUND_PAYS.map((m) => <button key={m} type="button" role="radio" aria-checked={pay === m} className={`chip${pay === m ? ' on' : ''}`} onClick={() => setPay(m)}>{payLabel(m)}</button>)}
      </div>
      <input className="input" value={why} maxLength={150} onChange={(e) => setWhy(e.target.value)} placeholder="سبب المرتجع" aria-label="سبب المرتجع" />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two">
        <button className="btn ghost" onClick={onCancel}>رجوع</button>
        <button className="btn" disabled={busy || !Object.values(qty).some((q) => q > 0)} onClick={() => void send()}>{busy ? '...' : 'سجّل المرتجع'}</button>
      </div>
    </section>
  );
}

/** «تعديل» (R15.6): change quantities, the discount or the payment; the original is kept, voided with the reason. */
function EditBox({ r, onDone, onCancel }: { r: Invoice; onDone: (x: Invoice) => void; onCancel: () => void }) {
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
      <h3 className="desk-h"><Icon name="edit" size={20} />تعديل فاتورة #{n(r.no)}</h3>
      <span className="small muted">الفاتورة دي هتتلغي بالسبب وتفضل محفوظة، وهتطلع فاتورة جديدة بدلها.</span>
      {r.items.map((l, i) => (
        <div key={i} className="between"><span>{l.name}</span>
          <span className="qty">
            <button aria-label="أقل" disabled={qty[i] === 0} onClick={() => setQty((x) => x.map((v, k) => (k === i ? v - 1 : v)))}><Icon name="minus" size={16} /></button>
            <b className="num">{n(qty[i])}</b>
            <button aria-label="زيادة" disabled={qty[i] >= 99} onClick={() => setQty((x) => x.map((v, k) => (k === i ? v + 1 : v)))}><Icon name="plus" size={16} /></button>
          </span></div>
      ))}
      <label className="between small"><span>خصم (جنيه)</span>
        <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 110 }} value={disc} onChange={(e) => setDisc(e.target.value.replace(/[^\d]/g, '').slice(0, 6))} aria-label="خصم بالجنيه" /></label>
      <div className="chips" role="radiogroup" aria-label="الدفع">
        {[...SPLIT_PAYS, ...(r.pay_method === 'credit' ? ['credit'] : [])].map((m) => <button key={m} type="button" role="radio" aria-checked={pay === m} className={`chip${pay === m ? ' on' : ''}`} onClick={() => setPay(m)}>{payLabel(m)}</button>)}
      </div>
      <input className="input" value={why} maxLength={150} onChange={(e) => setWhy(e.target.value)} placeholder="سبب التعديل" aria-label="سبب التعديل" />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two">
        <button className="btn ghost" onClick={onCancel}>رجوع</button>
        <button className="btn" disabled={busy || !lines.length} onClick={() => void send()}>{busy ? '...' : 'احفظ التعديل'}</button>
      </div>
    </section>
  );
}

/** الفواتير: every invoice by day, search by name / phone / number, open one. */
export function Invoices({ shopId }: { shopId: string }) {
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
  if (open) return <InvoiceView r={open} closeLabel="رجوع للفواتير" onClose={() => { setOpen(null); void load(); }} />;
  const live = (list ?? []).filter((r) => !r.voided_at);
  return (
    <div className="grid gap-3">
      <h2 className="desk-h"><Icon name="receipt" size={22} />الفواتير</h2>
      <div className="two-inputs">
        <input className="input num" type="date" value={day} max={cairoDay()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="اليوم" />
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر: اسم، رقم موبايل، أو رقم فاتورة" />
      </div>
      {err && <p className="err">{err}</p>}
      {list && list.length > 0 && <button className="btn ghost sm no-print" onClick={() => setBatch(true)}><Icon name="print" size={16} />اطبع أو PDF لفواتير اليوم كلها</button>}
      {batch && list && <BatchPrint list={list} onDone={() => setBatch(false)} />}
      {list && <div className="kpi-row">
        <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(live.length)}</b><span>فاتورة</span></div>
        <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(live.reduce((a, r) => a + r.total, 0))}</b><span>جنيه</span></div>
      </div>}
      {!list ? <div className="empty">بنحمّل...</div> : !list.length ? <div className="empty-ico"><Icon name="receipt" size={40} /><span>مفيش فواتير في اليوم ده.</span></div> : list.map((r) => (
        <button key={r.id} className={`qitem receipt-row${r.voided_at ? ' voided' : ''}`} onClick={() => openOne(r)}>
          <span className="qno num">#{r.no}</span>
          <div className="qmain"><b>{r.customer_name || 'زبون'}</b>{r.items.map((i) => i.name + ((i.qty ?? 1) > 1 ? ` ×${i.qty}` : '')).join(' + ')} · {payLabel(r.pay_method)}</div>
          <b className="num">{r.voided_at ? 'ملغية' : money(r.total)}</b>
        </button>
      ))}
    </div>
  );
}

/** R15.4 all the day's invoices in one print (or PDF from the print screen), one per page. */
function BatchPrint({ list, onDone }: { list: Invoice[]; onDone: () => void }) {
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
          <header><b>{r.shop_name ?? 'فاتورة'}</b>{look.address && <span className="small">{look.address}</span>}</header>
          <div className="between small"><span>{r.kind === 'return' ? 'مرتجع' : 'فاتورة'} #{r.no}</span><span>{fmtTime(r.created_at)}</span></div>
          {r.items.map((i, k) => <div key={k} className="inv-line"><span>{i.name}{(i.qty ?? 1) !== 1 ? ` × ${i.qty}` : ''}</span><span className="num">{money(i.total ?? i.price)}</span></div>)}
          <div className="between receipt-total"><b>الإجمالي</b><b className="num">{n(r.total)}</b></div>
          {r.voided_at && <div className="small">ملغية</div>}
          <footer className="small">{look.footer || 'شكرًا لزيارتك'}</footer>
        </article>
      ))}
    </div>
  );
}
