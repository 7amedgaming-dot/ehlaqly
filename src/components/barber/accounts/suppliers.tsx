'use client';
import { useT } from '@/lib/prefs-context';
import { onlyDigits, onlyPhone } from '@/lib/format';
import { Loading, softFail } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { useItems } from '../Catalog';
import { fmtTime } from '../pos-lib';
import { askConfirm } from '@/components/Dialogs';
import { OrderBox, PurchaseTools, SupplierStatement, type Order, type PurchaseRow } from '../SupplierExtras';
import { fmt, num, type Overview } from '../acc-lib';
import { useShopId, cashId, AccountPick } from './shared';

// ============================================================ الموردين
type Supplier = { id: string; name: string; phone: string | null; note: string; active: boolean; due: number;
  purchases: PurchaseRow[]; orders?: Order[];
  payments: { id: string; at: string; amount: number; note: string; voided_at: string | null }[] };

export function Suppliers({ shopId, o, d, onChange }: { shopId: string; o: Overview; d: number; onChange: () => void }) {
  const t = useT();
  const [list, setList] = useState<Supplier[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => call<Supplier[]>('acc_suppliers_list', { p_shop: shopId }).then(setList).catch(softFail(setList, [])), [shopId]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => {
    setMsg(null);
    try { const id = await call<string>('acc_supplier_save', { p_shop: shopId, p_id: null, p_name: name, p_phone: phone || null }); setName(''); setPhone(''); setOpen(id); void load(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const totalDue = (list ?? []).reduce((a, s) => a + Math.max(0, Number(s.due)), 0);
  return (
    <div className="grid gap-3">
      <div className="kpi"><Icon name="store" size={20} /><b className="num">{fmt(totalDue, d)}</b><span>{t('عليك للموردين')}</span></div>
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="plus" size={18} />{t('مورد جديد')}</h3>
        <div className="two-inputs">
          <input className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('اسم المورد')} aria-label={t('اسم المورد')} />
          <input className="input num" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(onlyPhone(e.target.value, 16))} placeholder={t('01xxxxxxxxx (اختياري)')} aria-label={t('01xxxxxxxxx (اختياري)')} />
        </div>
        <button className="btn sm" disabled={name.trim().length < 2} onClick={add}>{t('ضيف')}</button>
        {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      </section>
      {!list ? <Loading /> : list.map((s) => (
        <section key={s.id} className="card grid gap-2">
          <button className="between acc-staff-head" onClick={() => setOpen(open === s.id ? null : s.id)}><b>{t(s.name)}</b>
            <span className={`num ${Number(s.due) > 0 ? 'pos-out' : ''}`}>{Number(s.due) > 0 ? t('عليك') : Number(s.due) < 0 ? t('ليك') : t('خالص')} <b>{fmt(Math.abs(Number(s.due)), d)}</b></span></button>
          {open === s.id && <SupplierBox s={s} o={o} d={d} onChange={() => { void load(); onChange(); }} />}
        </section>
      ))}
    </div>
  );
}

function SupplierBox({ s, o, d, onChange }: { s: Supplier; o: Overview; d: number; onChange: () => void }) {
  const t = useT();
  const shopId = useShopId();
  const { items } = useItems(shopId);
  const [lines, setLines] = useState<{ item_id: string; qty: string; cost: string; exp?: string }[]>([]);
  const [paid, setPaid] = useState('');
  const [ship, setShip] = useState('');
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const [pay, setPay] = useState('');
  const [account, setAccount] = useState(cashId(o));
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const products = (items ?? []).filter((i) => i.active);
  const buy = async () => {
    setMsg(null);
    try {
      await call('acc_purchase_receive', { p_supplier: s.id, p_lines: lines.filter((l) => l.item_id && l.qty).map((l) => ({ item_id: l.item_id, qty: Number(l.qty), cost: num(l.cost) || 0, expires_on: l.exp || null })),
        p_shipping: num(ship) || 0, p_paid: num(paid) || 0, p_account: account, p_note: '', p_day: null, p_request: request });
      setLines([]); setPaid(''); setShip(''); setRequest(crypto.randomUUID()); setMsg({ ok: true, t: t('اتسجلت الفاتورة والمخزون زاد.') }); onChange();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const order = async () => {
    setMsg(null);
    try {
      await call('acc_po_create', { p_supplier: s.id, p_lines: lines.filter((l) => l.item_id && l.qty).map((l) => ({ item_id: l.item_id, qty: Number(l.qty), cost: num(l.cost) || 0 })),
        p_note: '', p_request: request });
      setLines([]); setShip(''); setRequest(crypto.randomUUID()); setMsg({ ok: true, t: t('الطلبية اتسجلت. سجّل الاستلام لما توصل.') }); onChange();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const payNow = async () => {
    setMsg(null);
    try { await call('acc_supplier_pay', { p_supplier: s.id, p_amount: num(pay), p_account: account }); setPay(''); onChange(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const voidBuy = async (id: string) => {
    if (!(await askConfirm(t('تلغي فاتورة الشراء؟ الكمية هتنقص من المخزون.')))) return;
    try { await call('acc_purchase_void', { p_purchase: id }); onChange(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const tot = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (num(l.cost) || 0), 0) + (num(ship) || 0);
  return (
    <div className="grid gap-2">
      {s.phone && <a className="btn sm ghost" style={{ justifySelf: 'start' }} href={`tel:${s.phone}`}><Icon name="phone" size={16} /><span className="num" dir="ltr">{s.phone}</span></a>}
      <b className="small">{t('فاتورة شراء')}</b>
      {!products.length && <span className="muted small">{t('ضيف المنتجات الأول من «المنتجات» عشان تشتريها.')}</span>}
      {lines.map((l, i) => (
        <div key={i} className="acc-buy-row">
          <select className="input" aria-label={t('صنف')} value={l.item_id} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, item_id: e.target.value, cost: y.cost || String(products.find((p) => p.id === e.target.value)?.cost ?? '') } : y)))}>
            <option value="">{t('اختار صنف')}</option>{products.map((p) => <option key={p.id} value={p.id}>{t(p.name)}</option>)}</select>
          <input className="input num" dir="ltr" inputMode="numeric" placeholder={t('الكمية')} aria-label={t('الكمية')} value={l.qty} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, qty: onlyDigits(e.target.value, 5) } : y)))} />
          <input className="input num" dir="ltr" inputMode="decimal" placeholder={t('سعر الواحدة')} aria-label={t('سعر الواحدة')} value={l.cost} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, cost: e.target.value } : y)))} />
          <button className="icon-btn" aria-label={t('شيل')} onClick={() => setLines((x) => x.filter((_, j) => j !== i))}><Icon name="x" size={16} /></button>
          {products.find((p) => p.id === l.item_id)?.track_stock && <label className="small" style={{ gridColumn: '1 / -1' }}>{t('تاريخ الصلاحية (اختياري)')}
            <input className="input" type="date" value={l.exp ?? ''} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, exp: e.target.value } : y)))} /></label>}
        </div>
      ))}
      {products.length > 0 && <button className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setLines((x) => [...x, { item_id: '', qty: '', cost: '' }])}><Icon name="plus" size={16} />{t('صنف')}</button>}
      {lines.length > 0 && (
        <>
          <label className="grid gap-1 small">{t('مصاريف الشحن (بتتوزّع على تكلفة الأصناف)')}
            <input className="input num" dir="ltr" inputMode="decimal" value={ship} onChange={(e) => setShip(e.target.value)} placeholder="0" /></label>
          <div className="between"><span>{t('الإجمالي')}</span><b className="num">{fmt(tot, d)}</b></div>
          <div className="two-inputs">
            <input className="input num" dir="ltr" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder={t('دفعت منها كام دلوقتي؟')} aria-label={t('دفعت منها كام دلوقتي؟')} />
            <AccountPick accounts={o.accounts} value={account} onChange={setAccount} />
          </div>
          <div className="chips"><button className="btn sm" onClick={buy}>{t('سجّل فاتورة الشراء')}</button>
            <button className="btn sm ghost" onClick={order}>{t('اطلبها من المورد (لسه موصلتش)')}</button></div>
        </>
      )}
      <hr />
      <div className="two-inputs">
        <input className="input num" dir="ltr" inputMode="decimal" value={pay} onChange={(e) => setPay(e.target.value)} placeholder={t('ادفع للمورد')} aria-label={t('ادفع للمورد')} />
        <button className="btn sm" disabled={!pay} onClick={payNow}>{t('ادفع')}</button>
      </div>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      {(s.orders ?? []).map((po) => <OrderBox key={po.id} o={po} onChange={onChange} />)}
      {s.purchases.map((p) => (
        <div key={p.id} className="grid gap-1">
          <div className={`between small${p.voided_at ? ' voided' : ''}`}><span>{t('شراء')} {p.day} · {p.lines.map((l) => `${l.name} ×${l.qty}`).join('، ')}</span>
            <span className="row"><b className="num">{p.voided_at ? t('ملغية') : fmt(p.total, d)}</b>{!p.voided_at && !Number(p.returned) && <button className="icon-btn" aria-label={t('الغي')} onClick={() => voidBuy(p.id)}><Icon name="x" size={14} /></button>}</span></div>
          <PurchaseTools shopId={shopId} p={p} onChange={onChange} />
        </div>
      ))}
      <SupplierStatement supplierId={s.id} />
      {s.payments.map((p) => <div key={p.id} className={`between small${p.voided_at ? ' voided' : ''}`}><span>{t('دفعة')} {fmtTime(p.at)}</span><b className="num pos-in">{fmt(p.amount, d)}</b></div>)}
    </div>
  );
}
