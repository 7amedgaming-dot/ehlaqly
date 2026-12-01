'use client';
import { onlyDigits, onlyPhone } from '@/lib/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { SERVICE_ICON } from '@/lib/catalog';
import { flushPush } from '@/lib/push';
import { PICK_SOURCES, SOURCES, type DeskInfo } from './ReceiptDesk';
import { useItems } from './Catalog';
import { charges } from './acc-lib';
import { InvoiceView } from './Invoice';
import {
  PAYS, SPLIT_PAYS, addLine, bookedPrices, count, discountOf, lineKey, money, n, payLabel, qtyOf, saleKey, subtotal, toServer,
  type Customer, type Invoice, type Line, type Pay, type Prefill,
} from './pos-lib';

type TabK = 'service' | 'product' | 'drink';
type Src = (typeof SOURCES)[number]['key'];
const digits = (v: string, len = 5) => onlyDigits(v, len);

/**
 * الكاشير: tap services, products and drinks into one cart, optional customer, pay → invoice.
 * One call (pos_sell) does it all on the server; the sale key makes a retry or a double tap safe.
 */
export default function Pos({ shopId, info, prefill, onClearPrefill, onSold, acc }: {
  acc?: { tax_pct: number; service_pct: number } | null;
  shopId: string; info: DeskInfo | null; prefill: Prefill; onClearPrefill: () => void; onSold?: () => void;
}) {
  const { items, reload: reloadItems } = useItems(shopId);
  const [tab, setTab] = useState<TabK>('service');
  const [q, setQ] = useState('');
  const [cart, setCart] = useState<Line[]>([]);
  const [disc, setDisc] = useState('');
  const [pay, setPay] = useState<Pay>('cash');
  const [parts, setParts] = useState<Record<string, string>>({});   // split payment: method → amount (R14.7)
  const [cust, setCust] = useState<{ id: string | null; name: string; phone: string }>({ id: null, name: '', phone: '' });
  const [source, setSource] = useState<Src | ''>('');
  const [barber, setBarber] = useState('');
  const [more, setMore] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [custom, setCustom] = useState<{ name: string; price: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Invoice | null>(null);
  const key = useRef(saleKey());

  const services = useMemo(() => (info?.services ?? []).filter((s) => s.offered), [info]);
  const priceOf = (k: string) => info?.services.find((s) => s.key === k);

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
  const d = discountOf(sub, disc);
  const extra = charges(sub - d, Number(acc?.service_pct ?? 0), 0);   // no taxes for now (owner's master plan, C-14)
  const total = sub - d + extra.service + extra.tax;
  const list = useMemo(() => {
    const t = q.trim();
    if (tab === 'service') return services.filter((s) => !t || s.name.includes(t)).map((s) => ({ k: `s:${s.key}`, line: { kind: 'service' as const, key: s.key, name: s.name, price: s.price }, icon: SERVICE_ICON[s.key as keyof typeof SERVICE_ICON] ?? 'scissors', photo: null as string | null, left: null as number | null, sub: '' }));
    return (items ?? []).filter((i) => i.kind === tab && i.active && (!t || i.name.includes(t) || i.category.includes(t))).map((i) => ({
      k: `i:${i.id}`, line: { kind: i.kind, item_id: i.id, name: i.name, price: i.price, max: i.track_stock ? i.stock : null },
      icon: i.kind === 'drink' ? 'drop' : 'store', photo: i.photo_url, left: i.track_stock ? i.stock : null, sub: i.category,
    }));
  }, [tab, q, services, items]);
  const counts = { service: services.length, product: (items ?? []).filter((i) => i.kind === 'product' && i.active).length, drink: (items ?? []).filter((i) => i.kind === 'drink' && i.active).length };

  const reset = () => {
    setCart([]); setDisc(''); setPay('cash'); setParts({}); setCust({ id: null, name: '', phone: '' }); setSource(''); setBarber(''); setMore(false); setSheet(false);
    key.current = saleKey();
  };
  const sell = async () => {
    setErr(null);
    if (!cart.length) return setErr('السلة فاضية. دوس على اللي اتعمل أو اتباع.');
    const payments = SPLIT_PAYS.map((m) => ({ method: m, amount: Number(parts[m] || 0) })).filter((x) => x.amount > 0);
    if (pay === 'split' && payments.reduce((a, x) => a + x.amount, 0) !== total) return setErr(`مجموع الأجزاء لازم يساوي ${n(total)} جنيه.`);
    if (pay === 'credit' && !cust.id && !cust.phone) return setErr('الآجل لزبون متسجل بس: اختار الزبون أو اكتب رقمه.');
    setBusy(true);
    try {
      const r = await call<Invoice>('pos_sell', {
        p_shop: shopId, p_key: key.current, p_lines: [...toServer(cart),
          ...(extra.service ? [{ kind: 'custom', name: `خدمة ${Number(acc!.service_pct)}%`, price: extra.service, qty: 1 }] : []),
          ...(extra.tax ? [{ kind: 'custom', name: `ضريبة ${Number(acc!.tax_pct)}%`, price: extra.tax, qty: 1 }] : [])], p_discount: d, p_pay: pay,
        p_customer: cust.id, p_name: cust.name, p_phone: cust.phone || null, p_source: source || null,
        p_ticket: prefill?.ticketId ?? null, p_barber: barber, p_note: '', p_payments: pay === 'split' ? payments : null,
      });
      setDone(r); reset(); onClearPrefill(); void reloadItems(); onSold?.(); flushPush();
    } catch (e) { setErr((e as Error).message); void reloadItems(); }
    finally { setBusy(false); }
  };

  if (done) return <InvoiceView r={done} fresh onClose={() => setDone(null)} />;

  const cartBox = (
    <aside className={`pos-cart${sheet ? ' open' : ''}`} aria-label="الحساب">
      <div className="between pos-cart-head"><h2 className="desk-h"><Icon name="receipt" size={20} />الحساب ({n(count(cart))})</h2>
        <button className="icon-btn pos-close" aria-label="اقفل" onClick={() => setSheet(false)}><Icon name="x" size={18} /></button></div>
      {!cart.length ? <div className="empty small">لسه مفيش حاجة. دوس على الخدمة أو المنتج.</div> : (
        <div className="pos-lines">
          {cart.map((l) => (
            <div key={lineKey(l)} className="pos-line">
              <span className="pos-line-name"><b>{l.name}</b><span className="small muted num">{money(l.price)}</span></span>
              <span className="qty">
                <button aria-label="أقل" onClick={() => setCart((c) => addLine(c, l, -1))}><Icon name="minus" size={16} /></button>
                <b className="num">{n(l.qty)}</b>
                <button aria-label="زيادة" disabled={l.max != null && l.qty >= l.max} onClick={() => setCart((c) => addLine(c, l, 1))}><Icon name="plus" size={16} /></button>
              </span>
              <b className="num pos-line-total">{money(l.price * l.qty)}</b>
            </div>
          ))}
        </div>
      )}
      <div className="pos-sums">
        <label className="pos-disc"><span>خصم</span><input className="input num" dir="ltr" value={disc} onChange={(e) => setDisc(e.target.value.replace(/[^\d٠-٩%]/g, '').slice(0, 6))} placeholder="0 أو 10%" aria-label="خصم بالجنيه أو بالنسبة" /></label>
        {d > 0 && <div className="between small muted"><span>قبل الخصم {money(sub)}</span><span className="num">- {money(d)}</span></div>}
        {extra.service > 0 && <div className="between small muted"><span>خدمة {n(Number(acc!.service_pct))}%</span><span className="num">+ {money(extra.service)}</span></div>}
        {extra.tax > 0 && <div className="between small muted"><span>ضريبة {n(Number(acc!.tax_pct))}%</span><span className="num">+ {money(extra.tax)}</span></div>}
      </div>
      <CustomerPick shopId={shopId} value={cust} onChange={setCust} />
      <div className="pos-pays" role="radiogroup" aria-label="الدفع">
        {PAYS.map((p) => <button key={p.key} role="radio" aria-checked={pay === p.key} className={`pos-pay${pay === p.key ? ' on' : ''}`} onClick={() => setPay(p.key)}><Icon name={p.icon} size={20} />{p.label}</button>)}
      </div>
      {pay === 'split' && (
        <div className="grid gap-2 pos-split">
          {SPLIT_PAYS.map((m) => (
            <label key={m} className="between small"><span>{payLabel(m)}</span>
              <input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 120 }} value={parts[m] ?? ''} aria-label={`المبلغ ${payLabel(m)}`}
                onChange={(e) => setParts((x) => ({ ...x, [m]: e.target.value.replace(/[^\d]/g, '').slice(0, 7) }))} /></label>
          ))}
          <span className="small muted num">{`المتقسّم ${n(SPLIT_PAYS.reduce((a, m) => a + Number(parts[m] || 0), 0))} من ${n(total)}`}</span>
        </div>
      )}
      {pay === 'credit' && <p className="note small"><Icon name="clock" size={16} /><span>الفاتورة كلها على الزبون، وبتتحصّل مرة واحدة من «الفواتير» ← «الآجل».</span></p>}
      <button type="button" className="link-btn small" onClick={() => setMore((v) => !v)}>{more ? 'أقل' : 'الزبون جه منين والحلاق'}</button>
      {more && (
        <div className="grid gap-2">
          <div className="chips">{PICK_SOURCES.map((s) => <button key={s.key} className={`chip${source === s.key ? ' on' : ''}`} onClick={() => setSource(source === s.key ? '' : s.key)}><Icon name={s.icon} size={16} />{s.label}</button>)}</div>
          {(info?.barbers.length ?? 0) > 1 && <div className="chips">{info!.barbers.map((b) => <button key={b} className={`chip${barber === b ? ' on' : ''}`} onClick={() => setBarber(barber === b ? '' : b)}>{b}</button>)}</div>}
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn lg pos-paybtn" disabled={busy || !cart.length} onClick={sell}>
        <Icon name="check" size={22} />{busy ? 'بنسجّل...' : `ادفع ${n(total)} جنيه`}
      </button>
    </aside>
  );

  return (
    <div className="pos">
      <div className="pos-pick grid gap-3">
        {prefill && (
          <div className="note ok pos-ticket"><Icon name="ticket" size={18} />
            <span className="grid"><b>حساب حجز: {prefill.name || 'زبون'}</b><span className="small">الحجز اتقفل. ضيف أي حاجة زيادة وبعدين ادفع عشان تطلع الفاتورة. لو سبته، هتلاقيه في الرئيسية تحت «من غير فاتورة».</span>
              <span className="row flex-wrap"><button className="link-btn small" onClick={() => { onClearPrefill(); reset(); }}>من غير فاتورة</button></span></span></div>
        )}
        <div className="pos-tabs" role="tablist">
          {([['service', 'خدمات', 'scissors'], ['product', 'منتجات', 'store'], ['drink', 'مشروبات', 'drop']] as const).map(([k, l, i]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setQ(''); }}>
              <Icon name={i} size={20} />{l}<span className="num small">{n(counts[k])}</span></button>
          ))}
        </div>
        {list.length > 8 || q ? <input className="input" placeholder="دوّر بالاسم" value={q} onChange={(e) => setQ(e.target.value)} /> : null}
        {(!info || (tab !== 'service' && !items)) ? <div className="empty">بنحمّل...</div> : !list.length ? (
          <div className="empty-ico"><Icon name={tab === 'drink' ? 'drop' : 'store'} size={36} />
            <span>{tab === 'service' ? 'مفيش خدمات شغالة.' : `مفيش ${tab === 'product' ? 'منتجات' : 'مشروبات'} لسه. ضيفها من «المزيد».`}</span></div>
        ) : (
          <div className="pos-tiles">
            {list.map((x) => {
              const inCart = qtyOf(cart, x.k);
              const out = x.left != null && x.left <= 0;
              return (
                <button key={x.k} className={`pos-tile${inCart ? ' on' : ''}${out ? ' out' : ''}`} disabled={out || (x.left != null && inCart >= x.left)}
                  onClick={() => setCart((c) => addLine(c, x.line))} aria-label={`${x.line.name} ${x.line.price} جنيه`}>
                  {x.photo ? <img src={x.photo} alt="" /> : <Icon name={x.icon} size={28} />}
                  <b>{x.line.name}</b><span className="num">{money(x.line.price)}</span>
                  {x.left != null && <span className={`pos-left${x.left <= 3 ? ' low' : ''}`}>{out ? 'خلص' : `فاضل ${n(x.left)}`}</span>}
                  {inCart > 0 && <span className="pos-badge num">{n(inCart)}</span>}
                </button>
              );
            })}
          </div>
        )}
        {custom ? (
          <div className="extra-row">
            <input className="input" placeholder="حاجة تانية (مثلاً: زيت)" value={custom.name} maxLength={40} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
            <input className="input num" dir="ltr" inputMode="numeric" placeholder="السعر" value={custom.price} onChange={(e) => setCustom({ ...custom, price: digits(e.target.value) })} />
            <button className="icon-btn" aria-label="ضيف" onClick={() => {
              if (!custom.name.trim() || custom.price === '') return;
              setCart((c) => addLine(c, { kind: 'custom', name: custom.name.trim(), price: Number(custom.price) })); setCustom(null);
            }}><Icon name="check" size={18} /></button>
          </div>
        ) : <button className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={() => setCustom({ name: '', price: '' })}><Icon name="plus" size={16} />حاجة تانية بسعر</button>}
      </div>
      {cartBox}
      {sheet && <div className="pos-scrim" onClick={() => setSheet(false)} />}
      <div className="pos-bar">
        <span className="save-total"><span className="small muted">{n(count(cart))} حاجة</span><b className="num">{n(total)} جنيه</b></span>
        <button className="btn lg" disabled={!cart.length} onClick={() => setSheet(true)}><Icon name="receipt" size={22} />الحساب</button>
      </div>
    </div>
  );
}

/** Optional customer: type a name or phone, pick from the book, or leave it for a new one. */
function CustomerPick({ shopId, value, onChange }: { shopId: string; value: { id: string | null; name: string; phone: string }; onChange: (v: { id: string | null; name: string; phone: string }) => void }) {
  const [hits, setHits] = useState<Customer[]>([]);
  const [focus, setFocus] = useState(false);
  const term = (value.phone || value.name).trim();
  useEffect(() => {
    if (value.id || term.length < 2) { setHits([]); return; }
    const t = setTimeout(() => void call<Customer[]>('shop_customer_search', { p_shop: shopId, p_q: term }).then(setHits).catch(() => setHits([])), 250);
    return () => clearTimeout(t);
  }, [shopId, term, value.id]);
  return (
    <div className="grid gap-2 pos-cust">
      <span className="small muted">الزبون (اختياري)</span>
      {value.id ? (
        <div className="between pos-cust-on"><span><Icon name="user" size={16} /> <b>{value.name || 'زبون'}</b> {value.phone && <span className="num small" dir="ltr">{value.phone}</span>}</span>
          <button className="link-btn small" onClick={() => onChange({ id: null, name: '', phone: '' })}>غيّر</button></div>
      ) : (
        <>
          <div className="two-inputs">
            <input className="input" value={value.name} maxLength={60} placeholder="الاسم" onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 200)} onChange={(e) => onChange({ ...value, name: e.target.value })} />
            <input className="input num" dir="ltr" inputMode="tel" value={value.phone} placeholder="01xxxxxxxxx" onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 200)}
              onChange={(e) => onChange({ ...value, phone: onlyPhone(e.target.value, 16) })} />
          </div>
          {focus && hits.length > 0 && (
            <div className="pos-hits">
              {hits.slice(0, 5).map((c) => (
                <button key={c.id} onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange({ id: c.id, name: c.name, phone: c.phone ?? '' }); setHits([]); }}>
                  <b>{c.name || 'زبون'}</b> <span className="num small" dir="ltr">{c.phone}</span> <span className="small muted">· {n(c.visits ?? 0)} زيارة</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
