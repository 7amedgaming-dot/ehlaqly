'use client';
import { useT } from '@/components/PrefsProvider';
import { onlyDigits, onlyPhone } from '@/lib/format';
import { Loading, softFail } from '@/components/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { call, sb } from '@/lib/sb';
import { clearSalesToReview, flushSales, isOffline, queuedSales, queueSale, salesToReview, type RefusedSale } from '@/lib/offline-sales';
import { isRefusal } from '@/lib/errors';
import { SERVICE_ICON } from '@/lib/catalog';
import { PICK_SOURCES } from '@/lib/receipt-source';
import type { DeskInfo } from './ReceiptDesk';
import { useItems } from './Catalog';
import { charges } from './acc-lib';
import { InvoiceView } from './Invoice';
import {
  PAYS, SPLIT_PAYS, addLine, bookedPrices, count, discountOf, heldList, heldSave, lineDiscounts, lineKey, price as money, n, payLabel, qtyOf, saleKey,
  subtotal, toServer, unitPrice, type Held,
  type Customer, type Extras, type Invoice, type Kind, type Line, type Pay, type Prefill,
} from './pos-lib';

type TabK = 'service' | 'product' | 'drink';
type Src = (typeof PICK_SOURCES)[number]['key'];
const digits = (v: string, len = 5) => onlyDigits(v, len);
type QuickSale = { amount: string; pay: 'cash' | 'instapay' | 'credit'; key: string; name: string; phone: string };
const QUICK_PAYS = [['cash', 'كاش'], ['instapay', 'تحويل'], ['credit', 'آجل']] as const;
const newQuick = (): QuickSale => ({ amount: '', pay: 'cash', key: saleKey(), name: '', phone: '' });

/**
 * الكاشير: tap services, products and drinks into one cart, optional customer, pay → invoice.
 * One call (pos_sell) does it all on the server; the sale key makes a retry or a double tap safe.
 */
export default function Pos({ shopId, info, prefill, onClearPrefill, onSold, acc }: {
  acc?: { tax_pct: number; service_pct: number; free_hand?: boolean; max_discount_pct?: number } | null;
  shopId: string; info: DeskInfo | null; prefill: Prefill; onClearPrefill: () => void; onSold?: () => void;
}) {
  const tr = useT();
  const { items, reload: reloadItems } = useItems(shopId);
  const [tab, setTab] = useState<TabK>('service');
  const [q, setQ] = useState('');
  const [cart, setCart] = useState<Line[]>([]);
  const [disc, setDisc] = useState('');
  const [pay, setPay] = useState<Pay>('cash');
  const [parts, setParts] = useState<Record<string, string>>({});   // split payment: method → amount (R14.7)
  const [given, setGiven] = useState('');            // cash handed over: the change (R14.9)
  const [account, setAccount] = useState<string | null>(null);   // «تاني»: one of the shop's own accounts (R14.6)
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<string | null>(null);   // the cart line opened for price / discount / worker
  const [held, setHeld] = useState<Held[]>([]);
  const [scan, setScan] = useState(false);
  const [cust, setCust] = useState<{ id: string | null; name: string; phone: string }>({ id: null, name: '', phone: '' });
  const [source, setSource] = useState<Src | ''>('');
  const [barber, setBarber] = useState('');
  const [more, setMore] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [custom, setCustom] = useState<{ name: string; price: string } | null>(null);
  // decision 18 / Ehlaqly 2.0: the quick sale opens first; «إضافة تفاصيل الفاتورة» closes it for the detailed sale
  const [quick, setQuick] = useState<QuickSale | null>(() => (prefill ? null : newQuick()));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Invoice | null>(null);
  const key = useRef(saleKey());

  useEffect(() => { setHeld(heldList(shopId)); void call<{ id: string; name: string }[]>('pos_accounts', { p_shop: shopId }).then(setAccounts).catch(softFail(setAccounts, [])); }, [shopId]);
  const services = useMemo(() => (info?.services ?? []).filter((s) => s.offered), [info]);
  const priceOf = (k: string) => info?.services.find((s) => s.key === k);
  // R13.5 a barber's own price for a service (the server prices the line the same way in pos_sell)
  const [workerPrices, setWorkerPrices] = useState<{ barber: string; key: string; price: number }[]>([]);
  useEffect(() => { void call<typeof workerPrices>('shop_worker_prices', { p_shop: shopId }).then((l) => setWorkerPrices(Array.isArray(l) ? l : [])).catch(softFail(setWorkerPrices, [])); }, [shopId]);
  // R13.5 the shop's bundles and add-ons, shown with the services
  const [extras, setExtras] = useState<Extras | null>(null);
  useEffect(() => { void call<Extras>('shop_extras', { p_shop: shopId }).then(setExtras).catch(softFail(setExtras, null)); }, [shopId]);
  /** A line's list price for its worker(s): one worker with an own price → that price; shared or none → the shop's. */
  const listPrice = (key: string, worker: string | undefined) =>
    (worker && !worker.includes(' + ') ? workerPrices.find((w) => w.barber === worker && w.key === key)?.price : undefined) ?? priceOf(key)?.price;

  // a booking opened in the POS: its services in the cart, its customer, the loyalty discount.
  // Once per booking: a later reload of the desk info must not wipe what the barber added meanwhile.
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (!prefill) { applied.current = null; return; }
    if (!info || applied.current === prefill.ticketId) return;   // wait for the prices, then apply once
    applied.current = prefill.ticketId;
    let c: Line[] = [];
    // booked prices (what pos_sell will charge): given by «خلص», or worked out from the booking's total
    const booked = prefill.prices ?? (prefill.total != null ? bookedPrices(prefill.services, (k) => priceOf(k)?.price ?? 0, prefill.total) : {});
    for (const k of prefill.services) { const s = priceOf(k); if (s) c = addLine(c, { kind: 'service', key: k, name: s.name, price: booked[k] ?? s.price }); }
    setCart(c); setCust({ id: null, name: prefill.name, phone: prefill.phone ?? '' }); setDisc(prefill.discount ? String(prefill.discount) : '');
    setSource('app'); setDone(null); setErr(null); key.current = saleKey();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill, info]);

  const sub = subtotal(cart);
  const ld = lineDiscounts(cart);
  const d = discountOf(sub - ld, disc);
  const extra = charges(sub - d, Number(acc?.service_pct ?? 0), 0);   // no taxes for now (owner's master plan, C-14)
  const total = sub - ld - d + extra.service + extra.tax;
  const change = Number(given || 0) - total;
  const list = useMemo(() => {
    const t = q.trim();
    if (tab === 'service') {
      const svcName = (k: string) => services.find((x) => x.key === k)?.name ?? k;
      const bundles = (extras?.bundles ?? []).filter((b) => b.active && (!t || b.name.includes(t))).map((b) => ({
        k: `b:${b.id}`, line: { kind: 'bundle' as Kind, ref: b.id, name: b.name, price: b.price }, icon: 'ticket' as const, photo: null as string | null, left: null as number | null,
        sub: b.services.map(svcName).join(' + ') }));
      const plain = services.filter((s) => !t || s.name.includes(t)).map((s) => ({ k: `s:${s.key}`, line: { kind: 'service' as Kind, key: s.key, name: s.name, price: s.price }, icon: SERVICE_ICON[s.key as keyof typeof SERVICE_ICON] ?? 'scissors', photo: null as string | null, left: null as number | null, sub: '' }));
      const opts = (extras?.options ?? []).filter((o) => o.active && (!t || o.name.includes(t))).map((o) => ({
        k: `o:${o.id}`, line: { kind: 'option' as Kind, ref: o.id, name: `${svcName(o.key)} · ${o.name}`, price: o.price }, icon: 'plus' as const, photo: null as string | null, left: null as number | null,
        sub: svcName(o.key) }));
      return [...bundles, ...plain, ...opts];
    }
    return (items ?? []).filter((i) => i.kind === tab && i.active && (!t || i.name.includes(t) || i.category.includes(t))).map((i) => ({
      k: `i:${i.id}`, line: { kind: i.kind, item_id: i.id, name: i.name, price: i.price, max: i.track_stock ? i.stock : null },
      icon: i.kind === 'drink' ? 'drop' : 'store', photo: i.photo_url, left: i.track_stock ? i.stock : null, sub: i.category,
    }));
  }, [tab, q, services, items, extras]);
  const counts = { service: services.length, product: (items ?? []).filter((i) => i.kind === 'product' && i.active).length, drink: (items ?? []).filter((i) => i.kind === 'drink' && i.active).length };

  const reset = () => {
    setCart([]); setDisc(''); setPay('cash'); setParts({}); setGiven(''); setAccount(null); setEditing(null); setCust({ id: null, name: '', phone: '' }); setSource(''); setBarber(''); setMore(false); setSheet(false);
    key.current = saleKey();
  };
  const sell = async () => {
    setErr(null);
    if (!cart.length) return setErr(tr('السلة فاضية. دوس على اللي اتعمل أو اتباع.'));
    const payments = SPLIT_PAYS.map((m) => ({ method: m, amount: Number(parts[m] || 0) })).filter((x) => x.amount > 0);
    if (pay === 'split' && payments.reduce((a, x) => a + x.amount, 0) !== total) return setErr(tr('مجموع الأجزاء لازم يساوي {v0} جنيه.', { v0: n(total) }));
    if (pay === 'credit' && !cust.id && !cust.phone) return setErr(tr('الآجل لزبون متسجل بس: اختار الزبون أو اكتب رقمه.'));
    setBusy(true);
    try {
      const r = await call<Invoice>('pos_sell', {
        p_shop: shopId, p_key: key.current, p_lines: [...toServer(cart),
          ...(extra.service ? [{ kind: 'custom', name: `خدمة ${Number(acc!.service_pct)}%`, price: extra.service, qty: 1 }] : []),
          ...(extra.tax ? [{ kind: 'custom', name: `ضريبة ${Number(acc!.tax_pct)}%`, price: extra.tax, qty: 1 }] : [])], p_discount: d, p_pay: pay,
        p_customer: cust.id, p_name: cust.name, p_phone: cust.phone || null, p_source: source || null,
        p_ticket: prefill?.ticketId ?? null, p_barber: barber, p_note: '', p_payments: pay === 'split' ? payments : null,
        p_account: pay === 'other' ? account : null,
      });
      setDone(r); reset(); onClearPrefill(); void reloadItems(); onSold?.();
    } catch (e) { setErr((e as Error).message); void reloadItems(); }
    finally { setBusy(false); }
  };

  // Ehlaqly 2.0 decision 24: quick sales made offline wait on this device (per account and shop) and go when the internet is back
  const [waiting, setWaiting] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  // sales the server refused: kept on the device until the barber has seen them («محتاج مراجعة»)
  const [review, setReview] = useState<RefusedSale[]>([]);
  const uid = async () => (await sb().auth.getSession()).data.session?.user.id ?? null;
  const sendQueued = async () => {
    const u = await uid(); if (!u) return;
    if (queuedSales(localStorage, u, shopId).length) {
      const r = await flushSales(localStorage, u, shopId, (a) => call('pos_sell', a), isRefusal);
      if (r.sent) { onSold?.(); setNote(tr('اتبعت {n} بيع اتسجل والنت فاصل.', { n: r.sent })); }
    }
    setWaiting(queuedSales(localStorage, u, shopId).length);
    setReview(salesToReview(localStorage, u, shopId));
  };
  const reviewed = async () => { const u = await uid(); if (u) clearSalesToReview(localStorage, u, shopId); setReview([]); };
  useEffect(() => {
    void sendQueued();
    const on = () => void sendQueued();
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [shopId]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Ehlaqly 2.0 decision 18: a quick sale by amount, one line «بيع سريع», on the same safe pos_sell path
  const quickSell = async () => {
    if (!quick) return;
    const amount = Number(quick.amount || 0);
    if (!Number.isInteger(amount) || amount < 1 || amount > 100000) return setErr(tr('اكتب المبلغ من 1 لـ 100,000 جنيه.'));
    const credit = quick.pay === 'credit';
    if (credit && !quick.phone) return setErr(tr('الآجل لزبون متسجل بس: اختار الزبون أو اكتب رقمه.'));
    setErr(null); setNote(null); setBusy(true);
    const args = {
      p_shop: shopId, p_key: quick.key, p_lines: [{ kind: 'custom', name: 'بيع سريع', price: amount, qty: 1 }],
      p_discount: 0, p_pay: quick.pay, p_barber: barber, p_note: '',
      ...(credit ? { p_name: quick.name.trim(), p_phone: quick.phone } : {}),
    };
    try {
      const r = await call<Invoice>('pos_sell', args);
      setDone(r); setQuick(newQuick()); onSold?.();
    } catch (e) {
      const u = isOffline(e) ? await uid() : null;
      if (!u) return setErr((e as Error).message);
      queueSale(localStorage, u, shopId, { key: quick.key, at: new Date().toISOString(), amount, args });
      setWaiting(queuedSales(localStorage, u, shopId).length); setQuick(newQuick());
      setNote(tr('النت فاصل: البيع اتحفظ على الجهاز ده وهيتبعت لوحده أول ما النت يرجع.'));
    }
    finally { setBusy(false); }
  };

  // R14.3 set this cart aside (this device) and pick another one up
  const hold = () => {
    if (!cart.length) return;
    const next = [{ id: saleKey(), at: new Date().toISOString(), cart, disc, name: cust.name, phone: cust.phone }, ...held];
    setHeld(next); heldSave(shopId, next); reset();
  };
  const resume = (h: Held) => {
    if (cart.length) hold();
    const rest = heldList(shopId).filter((x) => x.id !== h.id);
    setHeld(rest); heldSave(shopId, rest);
    setCart(h.cart); setDisc(h.disc); setCust({ id: null, name: h.name, phone: h.phone }); key.current = saleKey();
  };
  // R14.2 a barcode: a reader types it and presses Enter, or the camera reads it
  const byBarcode = async (code: string) => {
    const c = code.trim();
    if (!/^[0-9A-Za-z-]{4,32}$/.test(c)) return false;
    const it = await call<{ id: string; kind: 'product' | 'drink'; name: string; price: number; track_stock: boolean; stock: number } | null>('shop_item_by_barcode', { p_shop: shopId, p_code: c }).catch(() => null);
    if (!it) { setErr(tr('مفيش صنف بالباركود {c}.', { c })); return false; }
    setCart((x) => addLine(x, { kind: it.kind, item_id: it.id, name: it.name, price: it.price, max: it.track_stock ? it.stock : null }));
    setErr(null); setQ('');
    return true;
  };
  const setLine = (k: string, patch: Partial<Line>) => setCart((c) => c.map((l) => (lineKey(l) === k ? { ...l, ...patch } : l)));
  const workers = info?.barbers ?? [];

  if (done) return <InvoiceView r={done} fresh onClose={() => setDone(null)} />;

  const cartBox = (
    <aside className={`pos-cart${sheet ? ' open' : ''}`} aria-label={tr('الحساب')}>
      <div className="between pos-cart-head"><h2 className="desk-h"><Icon name="receipt" size={20} />{tr('الحساب (')}{n(count(cart))})</h2>
        <button className="icon-btn pos-close" aria-label={tr('اقفل')} onClick={() => setSheet(false)}><Icon name="x" size={18} /></button></div>
      {!cart.length ? <div className="empty small">{tr('لسه مفيش حاجة. دوس على الخدمة أو المنتج.')}</div> : (
        <div className="pos-lines">
          {cart.map((l) => (
            <div key={lineKey(l)} className="pos-line">
              <button type="button" className="pos-line-name link-btn" onClick={() => setEditing(editing === lineKey(l) ? null : lineKey(l))} aria-expanded={editing === lineKey(l)}>
                <b>{tr(l.name)}</b><span className="small muted num">{money(unitPrice(l))}{l.own != null && l.own !== l.price ? tr(' (بدل {v0})', { v0: money(l.price) }) : ''}{l.disc ? tr(' · خصم {v0}', { v0: money(l.disc) }) : ''}{l.worker ? ` · ${l.worker}` : ''}</span></button>
              <span className="qty">
                <button aria-label={tr('أقل')} onClick={() => setCart((c) => addLine(c, l, -1))}><Icon name="minus" size={16} /></button>
                <b className="num">{n(l.qty)}</b>
                <button aria-label={tr('زيادة')} disabled={l.max != null && l.qty >= l.max} onClick={() => setCart((c) => addLine(c, l, 1))}><Icon name="plus" size={16} /></button>
              </span>
              <b className="num pos-line-total">{money(unitPrice(l) * l.qty - Math.min(l.disc ?? 0, unitPrice(l) * l.qty))}</b>
              {editing === lineKey(l) && (
                <div className="pos-line-edit grid gap-2">
                  {acc?.free_hand && l.kind !== 'custom' && (
                    <label className="between small"><span>{tr('السعر')}</span>
                      <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 110 }} value={l.own ?? l.price} aria-label={tr('سعر {name}', { name: l.name })}
                        onChange={(e) => setLine(lineKey(l), { own: Number(e.target.value.replace(/[^\d]/g, '').slice(0, 6) || 0) })} /></label>
                  )}
                  <label className="between small"><span>{tr('خصم السطر (جنيه أو %)')}</span>
                    <input className="input num" dir="ltr" style={{ maxWidth: 110 }} defaultValue={l.disc ? String(l.disc) : ''} aria-label={tr('خصم {name}', { name: l.name })}
                      onChange={(e) => setLine(lineKey(l), { disc: discountOf(unitPrice(l) * l.qty, e.target.value.replace(/[^\d٠-٩%]/g, '').slice(0, 6)) })} /></label>
                  {(l.disc ?? 0) >= unitPrice(l) * l.qty && unitPrice(l) > 0 && (
                    <input className="input small" maxLength={80} value={l.free_reason ?? ''} placeholder={tr('ببلاش ليه؟')} aria-label={tr('سبب إنه ببلاش')}
                      onChange={(e) => setLine(lineKey(l), { free_reason: e.target.value })} />
                  )}
                  {workers.length > 1 && (
                    <div className="chips" aria-label={tr('مين عملها (لحد ٣، والعمولة بتتقسم)')}>{workers.map((w) => {
                      const cur = l.worker ? l.worker.split(' + ') : [];
                      const on = cur.includes(w);
                      const next = on ? cur.filter((x) => x !== w) : [...cur, w].slice(-3);
                      return <button key={w} type="button" aria-pressed={on} className={`chip${on ? ' on' : ''}`} onClick={() => {
                        const worker = next.length ? next.join(' + ') : undefined;
                        // a booked service keeps its booked price; any other service follows the worker's own price
                        const reprice = l.kind === 'service' && l.key && !prefill?.services.includes(l.key) ? listPrice(l.key, worker) : undefined;
                        setLine(lineKey(l), { worker, ...(reprice != null ? { price: reprice } : {}) });
                      }}>{w}</button>;
                    })}</div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="pos-sums">
        {ld > 0 && <div className="between small muted"><span>{tr('خصم على السطور')}</span><span className="num">- {money(ld)}</span></div>}
        {d > 0 && <div className="between small muted"><span>{tr('قبل الخصم')} {money(sub - ld)}</span><span className="num">- {money(d)}</span></div>}
        {pay === 'cash' && (
          <label className="pos-disc"><span>{tr('الزبون دفع')}</span><input className="input num" dir="ltr" inputMode="numeric" value={given} onChange={(e) => setGiven(e.target.value.replace(/[^\d]/g, '').slice(0, 7))} placeholder={String(total)} aria-label={tr('المبلغ اللي الزبون دفعه')} /></label>
        )}
        {pay === 'cash' && given !== '' && <div className="between small"><span>{change >= 0 ? tr('الباقي للزبون') : tr('لسه ناقص')}</span><b className="num">{money(Math.abs(change))}</b></div>}
        {extra.service > 0 && <div className="between small muted"><span>{tr('خدمة')} {n(Number(acc!.service_pct))}%</span><span className="num">+ {money(extra.service)}</span></div>}
        {extra.tax > 0 && <div className="between small muted"><span>{tr('ضريبة')} {n(Number(acc!.tax_pct))}%</span><span className="num">+ {money(extra.tax)}</span></div>}
      </div>
      <CustomerPick shopId={shopId} value={cust} onChange={setCust} />
      <div className="pos-pays" role="radiogroup" aria-label={tr('الدفع')}>
        {PAYS.map((p) => <button key={p.key} role="radio" aria-checked={pay === p.key} className={`pos-pay${pay === p.key ? ' on' : ''}`} onClick={() => setPay(p.key)}><Icon name={p.icon} size={20} />{tr(p.label)}</button>)}
      </div>
      {pay === 'split' && (
        <div className="grid gap-2 pos-split">
          {SPLIT_PAYS.map((m) => (
            <label key={m} className="between small"><span>{payLabel(m)}</span>
              <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 120 }} value={parts[m] ?? ''} aria-label={tr('المبلغ {v0}', { v0: payLabel(m) })}
                onChange={(e) => setParts((x) => ({ ...x, [m]: e.target.value.replace(/[^\d]/g, '').slice(0, 7) }))} /></label>
          ))}
          <span className="small muted num">{tr('المتقسّم {v0} من {v1}', { v0: n(SPLIT_PAYS.reduce((a, m) => a + Number(parts[m] || 0), 0)), v1: n(total) })}</span>
        </div>
      )}
      {pay === 'other' && accounts.length > 0 && (
        <div className="chips" role="radiogroup" aria-label={tr('الحساب')}>
          {accounts.map((a) => <button key={a.id} type="button" role="radio" aria-checked={account === a.id} className={`chip${account === a.id ? ' on' : ''}`} onClick={() => setAccount(account === a.id ? null : a.id)}>{tr(a.name)}</button>)}
        </div>
      )}
      {pay === 'credit' && <p className="note small"><Icon name="clock" size={16} /><span>{tr('الفاتورة كلها على الزبون، وبتتحصّل مرة واحدة من «الفواتير» ← «الآجل».')}</span></p>}
      <button type="button" className="link-btn small" onClick={() => setMore((v) => !v)}>{more ? tr('أقل') : tr('الزبون جه منين والحلاق')}</button>
      {more && (
        <div className="grid gap-2">
          <div className="chips">{PICK_SOURCES.map((s) => <button key={s.key} className={`chip${source === s.key ? ' on' : ''}`} onClick={() => setSource(source === s.key ? '' : s.key)}><Icon name={s.icon} size={16} />{tr(s.label)}</button>)}</div>
          {(info?.barbers.length ?? 0) > 1 && <div className="chips">{info!.barbers.map((b) => <button key={b} className={`chip${barber === b ? ' on' : ''}`} onClick={() => setBarber(barber === b ? '' : b)}>{b}</button>)}</div>}
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn ghost sm" disabled={!cart.length} onClick={hold}><Icon name="clock" size={16} />{tr('علّق الفاتورة وابدأ واحدة تانية')}</button>
      <button className="btn lg pos-paybtn" disabled={busy || !cart.length} onClick={sell}>
        <Icon name="check" size={22} />{busy ? tr('بنسجّل...') : tr('ادفع {v0} جنيه', { v0: n(total) })}
      </button>
    </aside>
  );

  return (
    <div className="pos">
      <div className="pos-pick grid gap-3">
        {prefill && (
          <div className="note ok pos-ticket"><Icon name="ticket" size={18} />
            <span className="grid"><b>{tr('حساب حجز:')} {prefill.name || tr('زبون')}</b><span className="small">{tr('الحجز اتقفل. ضيف أي حاجة زيادة وبعدين ادفع عشان تطلع الفاتورة. لو سبته، هتلاقيه في الرئيسية تحت «من غير فاتورة».')}</span>
              <span className="row flex-wrap"><button className="link-btn small" onClick={() => { onClearPrefill(); reset(); }}>{tr('من غير فاتورة')}</button></span></span></div>
        )}
        {held.length > 0 && (
          <div className="chips" aria-label={tr('فواتير معلّقة')}>
            {held.map((h) => <button key={h.id} type="button" className="chip" onClick={() => resume(h)}><Icon name="clock" size={14} />{h.name || tr('معلّقة')} · {n(h.cart.reduce((a, l) => a + l.qty, 0))}</button>)}
          </div>
        )}
        {quick ? (
          <div className="card grid gap-3 quick-sale" aria-label={tr('بيع سريع بالمبلغ')}>
            <b>{tr('بيع سريع بالمبلغ')}</b>
            <input className="input num quick-amt" dir="ltr" inputMode="numeric" placeholder="0" aria-label={tr('المبلغ')}
              value={quick.amount} onChange={(e) => setQuick({ ...quick, amount: digits(e.target.value, 6) })}
              onKeyDown={(e) => { if (e.key === 'Enter') void quickSell(); }} />
            <div className="seg-tabs" role="radiogroup" aria-label={tr('الدفع بـ')}>
              {QUICK_PAYS.map(([m, l]) => (
                <button key={m} type="button" role="radio" aria-checked={quick.pay === m} className={quick.pay === m ? 'on' : ''}
                  onClick={() => setQuick({ ...quick, pay: m })}>{tr(l)}</button>
              ))}
            </div>
            {quick.pay === 'credit' && (
              <div className="two-inputs">
                <input className="input" placeholder={tr('اسم الزبون')} aria-label={tr('اسم الزبون')} maxLength={60} value={quick.name} onChange={(e) => setQuick({ ...quick, name: e.target.value })} />
                <input className="input num" dir="ltr" type="tel" inputMode="tel" placeholder={tr('رقم الموبايل')} aria-label={tr('رقم الموبايل')} maxLength={16} value={quick.phone}
                  onChange={(e) => setQuick({ ...quick, phone: onlyPhone(e.target.value, 16) })} />
              </div>
            )}
            {err && <p className="err" role="alert">{err}</p>}
            {note && <p className="small" role="status">{note}</p>}
            {waiting > 0 && <p className="small muted" role="status">{tr('مستني النت: {n} بيع على الجهاز ده.', { n: waiting })}</p>}
            {review.length > 0 && (
              <div className="note warn small" role="alert">
                <b>{tr('محتاج مراجعة: بيع اتسجل والنت فاصل والسيستم رفضه')}</b>
                {review.map((x) => <span key={x.sale.key}>{x.sale.amount} {tr('ج')}: {x.message}</span>)}
                <button type="button" className="link-btn small" onClick={() => void reviewed()}>{tr('شفتها')}</button>
              </div>
            )}
            <button type="button" className="btn lg" disabled={busy || !quick.amount} onClick={() => void quickSell()}><Icon name="check" size={20} />{tr('تسجيل عملية البيع')}</button>
            <button type="button" className="link-btn small" style={{ justifySelf: 'center' }} onClick={() => setQuick(null)}>{tr('إضافة تفاصيل الفاتورة عند الحاجة')}</button>
          </div>
        ) : (
          <button type="button" className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => setQuick(newQuick())}>
            <Icon name="cash" size={16} />{tr('بيع سريع بالمبلغ')}
          </button>
        )}
        <div className="row">
          <input className="input" dir="ltr" placeholder={tr('باركود')} aria-label={tr('باركود')} inputMode="numeric"
            onKeyDown={(e) => { if (e.key === 'Enter') { const el = e.currentTarget; void byBarcode(el.value).then((ok) => { if (ok) el.value = ''; }); } }} />
          {typeof window !== 'undefined' && 'BarcodeDetector' in window && (
            <button type="button" className="icon-btn" aria-label={tr('اقرا الباركود بالكاميرا')} onClick={() => setScan(true)}><Icon name="camera" size={20} /></button>
          )}
        </div>
        {scan && <CameraScan onCode={(c) => { setScan(false); void byBarcode(c); }} onClose={() => setScan(false)} />}
        <div className="pos-tabs" role="tablist">
          {([['service', 'خدمات', 'scissors'], ['product', 'منتجات', 'store'], ['drink', 'مشروبات', 'drop']] as const).map(([k, l, i]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setQ(''); }}>
              <Icon name={i} size={20} />{l}<span className="num small">{n(counts[k])}</span></button>
          ))}
        </div>
        {list.length > 8 || q ? <input className="input" placeholder={tr('دوّر بالاسم')} aria-label={tr('دوّر بالاسم')} value={q} onChange={(e) => setQ(e.target.value)} /> : null}
        {(!info || (tab !== 'service' && !items)) ? <Loading /> : !list.length ? (
          <div className="empty-ico"><Icon name={tab === 'drink' ? 'drop' : 'store'} size={36} />
            <span>{tab === 'service' ? tr('مفيش خدمات شغالة.') : tr('مفيش {v0} لسه. ضيفها من «المزيد».', { v0: tab === 'product' ? 'منتجات' : 'مشروبات' })}</span></div>
        ) : (
          <div className="pos-tiles">
            {list.map((x) => {
              const inCart = qtyOf(cart, x.k);
              const out = x.left != null && x.left <= 0;
              return (
                <button key={x.k} className={`pos-tile${inCart ? ' on' : ''}${out ? ' out' : ''}`} disabled={out || (x.left != null && inCart >= x.left)}
                  onClick={() => setCart((c) => addLine(c, x.line))} aria-label={tr('{name} {price} جنيه', { name: x.line.name, price: x.line.price })}>
                  {x.photo ? <img src={x.photo} alt="" /> : <Icon name={x.icon} size={28} />}
                  <b>{tr(x.line.name)}</b><span className="num">{money(x.line.price)}</span>
                  {x.left != null && <span className={`pos-left${x.left <= 3 ? ' low' : ''}`}>{out ? tr('خلص') : tr('فاضل {v0}', { v0: n(x.left) })}</span>}
                  {inCart > 0 && <span className="pos-badge num">{n(inCart)}</span>}
                </button>
              );
            })}
          </div>
        )}
        {custom ? (
          <div className="extra-row">
            <input className="input" placeholder={tr('حاجة تانية (مثلاً: زيت)')} aria-label={tr('حاجة تانية (مثلاً: زيت)')} value={custom.name} maxLength={40} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
            <input className="input num" dir="ltr" inputMode="numeric" placeholder={tr('السعر')} aria-label={tr('السعر')} value={custom.price} onChange={(e) => setCustom({ ...custom, price: digits(e.target.value) })} />
            <button className="icon-btn" aria-label={tr('ضيف')} onClick={() => {
              if (!custom.name.trim() || custom.price === '') return;
              setCart((c) => addLine(c, { kind: 'custom', name: custom.name.trim(), price: Number(custom.price) })); setCustom(null);
            }}><Icon name="check" size={18} /></button>
          </div>
        ) : <button className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => setCustom({ name: '', price: '' })}><Icon name="plus" size={16} />{tr('حاجة تانية بسعر')}</button>}
      </div>
      {cartBox}
      {sheet && <div className="pos-scrim" onClick={() => setSheet(false)} />}
      <div className="pos-bar">
        <span className="save-total"><span className="small muted">{n(count(cart))} {tr('حاجة')}</span><b className="num">{n(total)} {tr('جنيه')}</b></span>
        <button className="btn lg" disabled={!cart.length} onClick={() => setSheet(true)}><Icon name="receipt" size={22} />{tr('الحساب')}</button>
      </div>
    </div>
  );
}

/** Optional customer: type a name or phone, pick from the book, or leave it for a new one. */
function CustomerPick({ shopId, value, onChange }: { shopId: string; value: { id: string | null; name: string; phone: string }; onChange: (v: { id: string | null; name: string; phone: string }) => void }) {
  const tr = useT();
  const [hits, setHits] = useState<Customer[]>([]);
  const [focus, setFocus] = useState(false);
  const term = (value.phone || value.name).trim();
  useEffect(() => {
    if (value.id || term.length < 2) { setHits([]); return; }
    const t = setTimeout(() => void call<Customer[]>('shop_customer_search', { p_shop: shopId, p_q: term }).then(setHits).catch(softFail(setHits, [])), 250);
    return () => clearTimeout(t);
  }, [shopId, term, value.id]);
  return (
    <div className="grid gap-2 pos-cust">
      <span className="small muted">{tr('الزبون (اختياري)')}</span>
      {value.id ? (
        <div className="between pos-cust-on"><span><Icon name="user" size={16} /> <b>{value.name || tr('زبون')}</b> {value.phone && <span className="num small" dir="ltr">{value.phone}</span>}</span>
          <button className="link-btn small" onClick={() => onChange({ id: null, name: '', phone: '' })}>{tr('غيّر')}</button></div>
      ) : (
        <>
          <div className="two-inputs">
            <input className="input" value={value.name} maxLength={60} placeholder={tr('الاسم')} aria-label={tr('الاسم')} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 200)} onChange={(e) => onChange({ ...value, name: e.target.value })} />
            <input className="input num" dir="ltr" inputMode="tel" value={value.phone} placeholder="01xxxxxxxxx" aria-label="01xxxxxxxxx" onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 200)}
              onChange={(e) => onChange({ ...value, phone: onlyPhone(e.target.value, 16) })} />
          </div>
          {focus && hits.length > 0 && (
            <div className="pos-hits">
              {hits.slice(0, 5).map((c) => (
                <button key={c.id} onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange({ id: c.id, name: c.name, phone: c.phone ?? '' }); setHits([]); }}>
                  <b>{c.name || tr('زبون')}</b> <span className="num small" dir="ltr">{c.phone}</span> <span className="small muted">· {n(c.visits ?? 0)} {tr('زيارة')}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** R14.2 reads a barcode with the camera (BarcodeDetector, where the browser has it). */
function CameraScan({ onCode, onClose }: { onCode: (c: string) => void; onClose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let stream: MediaStream | null = null; let stop = false;
    type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
    const D = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    const det = new D({ formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'upc_e', 'qr_code'] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!ref.current) return;
        ref.current.srcObject = stream; await ref.current.play();
        while (!stop) {
          const r = await det.detect(ref.current).catch(() => []);
          if (r[0]?.rawValue) { onCode(r[0].rawValue); return; }
          await new Promise((ok) => setTimeout(ok, 250));
        }
      } catch { setErr(t('مش قادرين نفتح الكاميرا.')); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [onCode]);
  return (
    <div className="card grid gap-2">
      <video ref={ref} muted playsInline style={{ width: '100%', borderRadius: 12 }} />
      {err && <p className="err">{err}</p>}
      <button className="btn ghost sm" onClick={onClose}>{t('اقفل الكاميرا')}</button>
    </div>
  );
}
