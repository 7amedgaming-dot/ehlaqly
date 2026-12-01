'use client';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { sourceLabel } from './ReceiptDesk';
import { useReceiptHeader, useReceiptNote } from './Customize';
import { useShopLogoUrl } from './shop-logo';
import { cairoDay, fmtTime, invoiceText, money, n, payLabel, type Invoice } from './pos-lib';
import { askText } from '@/components/Dialogs';

/** One invoice: shop name, number, time, customer, lines, discount, total and payment. Print, share or cancel it. */
export function InvoiceView({ r, onClose, closeLabel = 'بيعة جديدة', fresh, onVoided }: {
  r: Invoice; onClose: () => void; closeLabel?: string; fresh?: boolean; onVoided?: (r: Invoice) => void;
}) {
  const [err, setErr] = useState<string | null>(null);
  const note = useReceiptNote();
  const head = useReceiptHeader();
  const logo = useShopLogoUrl();   // the shop's logo on top of the invoice (R8.5)
  const [cur, setCur] = useState(r);
  useEffect(() => setCur(r), [r]);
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
      <article className={`receipt${cur.voided_at ? ' voided' : ''}`} id="print-receipt">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <header>{logo && <img src={logo} alt="" className="receipt-logo" />}<b>{cur.shop_name ?? 'فاتورة'}</b>{cur.shop_area && <span className="small muted">{cur.shop_area}</span>}{head && <span className="small">{head}</span>}</header>
        <div className="between small"><span>فاتورة رقم <b className="num">#{cur.no}</b></span><span className="muted">{fmtTime(cur.created_at)}</span></div>
        {(cur.customer_name || cur.customer_phone) && <div className="small">الزبون: {cur.customer_name || '—'} {cur.customer_phone && <span className="num" dir="ltr">{cur.customer_phone}</span>}</div>}
        <div className="small muted">{sourceLabel(cur.source)}{cur.barber ? ` · الحلاق: ${cur.barber}` : ''}</div>
        <hr />
        {cur.items.map((i, k) => {
          const q = i.qty ?? 1;
          return (
            <div key={k} className="inv-line">
              <span>{i.name}{q > 1 && <span className="muted num"> × {n(q)}</span>}</span>
              <span className="num">{money(i.total ?? i.price * q)}</span>
            </div>
          );
        })}
        {cur.discount > 0 && <><hr /><div className="between muted"><span>قبل الخصم</span><span className="num">{money(cur.total + cur.discount)}</span></div>
          <div className="between muted"><span>خصم</span><span className="num">- {money(cur.discount)}</span></div></>}
        <hr />
        <div className="between receipt-total"><b>الإجمالي</b><b className="num">{n(cur.total)} جنيه</b></div>
        <div className="between small"><span>الدفع</span><b>{payLabel(cur.pay_method)}</b></div>
        {cur.payments?.map((x) => <div key={x.method} className="between small muted"><span>{payLabel(x.method)}</span><span className="num">{money(x.amount)}</span></div>)}
        {cur.pay_method === 'credit' && <div className="between small"><span>الآجل</span><b>{cur.credit_paid_at ? 'اتحصّل' : 'لسه عليه'}</b></div>}
        <footer className="small muted">{note || 'شكرًا لزيارتك'} · احلقلي</footer>
      </article>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="actions two">
        <button className="btn ghost" onClick={share}><Icon name="share" size={20} />ابعتها</button>
        <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size={20} />اطبع</button>
      </div>
      <button className="btn lg" onClick={onClose}><Icon name={closeLabel === 'بيعة جديدة' ? 'plus' : 'arrowBack'} size={22} />{closeLabel}</button>
      {!cur.voided_at && <button className="btn ghost danger sm" style={{ justifySelf: 'center' }} onClick={voidIt}><Icon name="x" size={16} />الغي الفاتورة</button>}
    </div>
  );
}

/** الفواتير: every invoice by day, search by name / phone / number, open one. */
export function Invoices({ shopId }: { shopId: string }) {
  const [day, setDay] = useState(cairoDay());
  const [q, setQ] = useState('');
  const [list, setList] = useState<Invoice[] | null>(null);
  const [open, setOpen] = useState<Invoice | null>(null);
  const [err, setErr] = useState<string | null>(null);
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
