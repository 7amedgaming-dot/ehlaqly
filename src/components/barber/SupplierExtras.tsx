'use client';
import { uiLocale } from '@/lib/i18n';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { call, sb } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';
import { askConfirm } from '@/components/Dialogs';
import { onlyDigits } from '@/lib/format';
import { n } from './pos-lib';

export type PoLine = { item_id: string; name: string; qty: number; cost: number; received: number };
export type Order = { id: string; status: 'ordered' | 'partial' | 'received' | 'cancelled'; lines: PoLine[]; note: string; created_at: string };
export type PurchaseRow = { id: string; day: string; total: number; voided_at: string | null; returned?: number; attachment_url?: string | null;
  lines: { item_id?: string; name: string; qty: number; cost: number; unit_cost?: number }[] };
type Statement = { opening: number; closing: number; rows: { day: string; kind: 'purchase' | 'return' | 'payment'; amount: number; balance: number; note: string }[] };

const fmt = (x: number) => `${n(Math.round(Number(x) * 100) / 100)} ج`;

/** One open purchase order: receive what arrived (part or all), or close it. */
export function OrderBox({ o, onChange }: { o: Order; onChange: () => void }) {
  const t = useT();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [ship, setShip] = useState('');
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = o.status === 'ordered' || o.status === 'partial';
  const receive = async (all: boolean) => {
    setErr(null); setBusy(true);
    const lines = o.lines.map((l) => ({ item_id: l.item_id, qty: all ? l.qty - l.received : Number(qty[l.item_id] || 0) })).filter((l) => l.qty > 0);
    try {
      await call('acc_po_receive', { p_po: o.id, p_lines: lines, p_shipping: Number(ship) || 0, p_paid: 0, p_account: null, p_request: request });
      setQty({}); setShip(''); setRequest(crypto.randomUUID()); onChange();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const cancel = async () => {
    if (!(await askConfirm(t('تقفل الطلب؟ اللي موصلش مش هيتحسب عليك.')))) return;
    try { await call('acc_po_cancel', { p_po: o.id }); onChange(); } catch (e) { setErr((e as Error).message); }
  };
  const label = { ordered: t('مطلوب'), partial: t('وصل جزء'), received: t('وصل كله'), cancelled: t('اتقفل') }[o.status];
  return (
    <div className={`grid gap-1 mg-stock${o.status === 'cancelled' ? ' voided' : ''}`}>
      <div className="between small"><b>{t('طلبية')} {new Date(o.created_at).toLocaleDateString(uiLocale())}</b><span className="pill">{label}</span></div>
      {o.lines.map((l) => (
        <div key={l.item_id} className="between small"><span>{t(l.name)} <span className="muted num">{n(l.received)} / {n(l.qty)}</span></span>
          {open && l.received < l.qty && <input className="input num" style={{ maxWidth: '5rem' }} dir="ltr" inputMode="numeric" aria-label={t(l.name)}
            placeholder={String(l.qty - l.received)} value={qty[l.item_id] ?? ''} onChange={(e) => setQty((x) => ({ ...x, [l.item_id]: onlyDigits(e.target.value, 5) }))} />}
        </div>
      ))}
      {open && <>
        <input className="input num" dir="ltr" inputMode="decimal" value={ship} onChange={(e) => setShip(e.target.value)} placeholder={t('مصاريف الشحن')} aria-label={t('مصاريف الشحن')} />
        <div className="chips">
          <button className="btn sm" disabled={busy} onClick={() => receive(true)}>{t('استلم الباقي كله')}</button>
          <button className="btn sm ghost" disabled={busy || !Object.values(qty).some((v) => Number(v) > 0)} onClick={() => receive(false)}>{t('استلم الكميات دي')}</button>
          <button className="btn sm ghost" disabled={busy} onClick={cancel}>{t('اقفل الطلب')}</button>
        </div>
      </>}
      {err && <p className="err">{err}</p>}
    </div>
  );
}

/** Return goods from one purchase to the supplier, and attach a photo of the supplier's invoice. */
export function PurchaseTools({ shopId, p, onChange }: { shopId: string; p: PurchaseRow; onChange: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (p.voided_at) return null;
  const doReturn = async () => {
    setErr(null); setBusy(true);
    try {
      await call('acc_purchase_return', { p_purchase: p.id, p_note: '', p_request: request,
        p_lines: p.lines.filter((l) => l.item_id && Number(qty[l.item_id]) > 0).map((l) => ({ item_id: l.item_id, qty: Number(qty[l.item_id!]) })) });
      setQty({}); setOpen(false); setRequest(crypto.randomUUID()); onChange();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const attach = async (file: File) => {
    setErr(null); setBusy(true);
    try {
      const { data } = await sb().auth.getSession();
      const body = new FormData();
      body.append('shop', shopId);
      body.append('file', file, file.name || 'bill.jpg');
      const res = await fetch('/api/shop-photo', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token}` }, body });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || t('مقدرناش نرفع الصورة.'));
      await call('acc_purchase_attach', { p_purchase: p.id, p_url: j.url });
      onChange();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-1">
      <div className="chips">
        {Number(p.returned) > 0 && <span className="small muted">{t('مرتجع')} {fmt(Number(p.returned))}</span>}
        <button className="btn sm ghost" onClick={() => setOpen(!open)}>{t('رجّع للمورد')}</button>
        {p.attachment_url
          ? <a className="btn sm ghost" href={p.attachment_url} target="_blank" rel="noreferrer"><Icon name="image" size={14} />{t('صورة الفاتورة')}</a>
          : <label className="btn sm ghost"><Icon name="camera" size={14} />{t('صورة الفاتورة')}
              <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void attach(f); }} /></label>}
      </div>
      {open && <div className="grid gap-1 mg-stock">
        {p.lines.filter((l) => l.item_id).map((l) => (
          <div key={l.item_id} className="between small"><span>{t(l.name)} <span className="muted num">× {n(l.qty)}</span></span>
            <input className="input num" style={{ maxWidth: '5rem' }} dir="ltr" inputMode="numeric" aria-label={t(l.name)} placeholder="0"
              value={qty[l.item_id!] ?? ''} onChange={(e) => setQty((x) => ({ ...x, [l.item_id!]: onlyDigits(e.target.value, 5) }))} /></div>
        ))}
        <button className="btn sm" style={{ justifySelf: 'start' }} disabled={busy || !Object.values(qty).some((v) => Number(v) > 0)} onClick={doReturn}>{t('سجّل المرتجع')}</button>
      </div>}
      {err && <p className="err">{err}</p>}
    </div>
  );
}

/** كشف حساب المورد: opening balance, each move with a running balance, closing balance. */
export function SupplierStatement({ supplierId }: { supplierId: string }) {
  const t = useT();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const back = new Date(Date.now() - 90 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const [from, setFrom] = useState(back);
  const [to, setTo] = useState(today);
  const [s, setS] = useState<Statement | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => { setErr(null); call<Statement>('acc_supplier_statement', { p_supplier: supplierId, p_from: from, p_to: to }).then(setS).catch((e) => setErr((e as Error).message)); };
  const kind = { purchase: t('شراء'), return: t('مرتجع'), payment: t('دفعة') };
  return (
    <div className="grid gap-1">
      <div className="two-inputs">
        <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t('من')} />
        <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('لحد')} />
      </div>
      <button className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={load}>{t('كشف حساب')}</button>
      {err && <p className="err">{err}</p>}
      {s && <div className="grid gap-1">
        <div className="between small"><span>{t('رصيد أول المدة')}</span><b className="num">{fmt(s.opening)}</b></div>
        {s.rows.map((r, i) => <div key={i} className="between small"><span>{r.day} · {kind[r.kind]}</span>
          <span className="num">{fmt(r.amount)} → <b>{fmt(r.balance)}</b></span></div>)}
        <div className="between small"><span>{t('رصيد آخر المدة')}</span><b className="num">{fmt(s.closing)}</b></div>
      </div>}
    </div>
  );
}
