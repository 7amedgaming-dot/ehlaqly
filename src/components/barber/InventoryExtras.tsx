'use client';
import { useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';
import { onlyDigits } from '@/lib/format';
import { code128Bars } from '@/lib/code128';
import { price as money, n, type Item } from './pos-lib';

type Exp = { item_id: string; name: string; expires_on: string; qty: number; days_left: number; expired: boolean };

/** Expired or soon-expiring stock (R18.4); the owner can also date units already on the shelf. */
export function ExpiryCard({ shopId, owner, items }: { shopId: string; owner: boolean; items: Item[] }) {
  const t = useT();
  const [days, setDays] = useState(30);
  const [list, setList] = useState<Exp[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [add, setAdd] = useState({ item: '', date: '', qty: '' });
  const load = () => call<Exp[]>('inventory_expiry', { p_shop: shopId, p_days: days }).then(setList).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [shopId, days]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tracked = items.filter((i) => i.kind === 'product' && i.track_stock && i.active && i.stock > 0);
  const save = async () => {
    setErr(null);
    try {
      await call('shop_item_add_expiry', { p_item: add.item, p_expires_on: add.date, p_qty: Number(add.qty) });
      setAdd({ item: '', date: '', qty: '' }); await load();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <section className="card grid gap-2">
      <div className="between"><h3 className="desk-h"><Icon name="calendar" size={18} />{t('الصلاحية')}</h3>
        <select className="input" style={{ maxWidth: '9rem' }} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label={t('خلال')}>
          {[7, 30, 90].map((d) => <option key={d} value={d}>{t('خلال')} {n(d)} {t('يوم')}</option>)}
        </select></div>
      {!list ? <Loading /> : !list.length
        ? <p className="small muted">{t('مفيش حاجة هتخلص صلاحيتها قريب.')}</p>
        : list.map((e, i) => <div key={i} className="between small"><span><b>{t(e.name)}</b> <span className="muted num">× {n(e.qty)}</span></span>
            <span className={`pill ${e.expired ? 'off' : 'warn'}`}>{e.expired ? t('خلصت صلاحيته') : t('{v0} {v1}', { v0: n(e.days_left), v1: t('يوم') })} · <span className="num">{e.expires_on}</span></span></div>)}
      {owner && tracked.length > 0 && <details>
        <summary className="small">{t('سجّل صلاحية لكمية موجودة')}</summary>
        <div className="grid gap-1">
          <select className="input" aria-label={t('اختار صنف')} value={add.item} onChange={(e) => setAdd({ ...add, item: e.target.value })}>
            <option value="">{t('اختار صنف')}</option>{tracked.map((i) => <option key={i.id} value={i.id}>{t(i.name)} ({n(i.stock)})</option>)}</select>
          <div className="two-inputs">
            <input className="input" type="date" value={add.date} onChange={(e) => setAdd({ ...add, date: e.target.value })} aria-label={t('تاريخ الصلاحية')} />
            <input className="input num" dir="ltr" inputMode="numeric" placeholder={t('الكمية')} aria-label={t('الكمية')} value={add.qty} onChange={(e) => setAdd({ ...add, qty: onlyDigits(e.target.value, 5) })} />
          </div>
          <button className="btn sm" style={{ justifySelf: 'start' }} disabled={!add.item || !add.date || !add.qty} onClick={save}>{t('سجّل')}</button>
        </div>
      </details>}
      {err && <p className="err">{err}</p>}
    </section>
  );
}

/** Product labels (R18.10): name, price and a Code 128 barcode, as many copies as needed, printed on any paper. */
export function LabelPrint({ items }: { items: Item[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [copies, setCopies] = useState<Record<string, string>>({});
  const list = items.filter((i) => i.active && i.kind === 'product');
  const chosen = list.flatMap((i) => Array.from({ length: Math.min(Number(copies[i.id] || 0), 200) }, () => i));
  if (!list.length) return null;
  return (
    <section className="card grid gap-2">
      <button className="between no-print" onClick={() => setOpen(!open)}><h3 className="desk-h"><Icon name="print" size={18} />{t('ملصقات الأصناف')}</h3>
        <Icon name="chevron" size={16} /></button>
      {open && <div className="grid gap-2 no-print">
        {list.map((i) => <div key={i.id} className="between small"><span>{t(i.name)} <span className="muted">{i.barcode || t('من غير باركود')}</span></span>
          <input className="input num" style={{ maxWidth: '5rem' }} dir="ltr" inputMode="numeric" placeholder="0" aria-label={t(i.name)}
            value={copies[i.id] ?? ''} onChange={(e) => setCopies((c) => ({ ...c, [i.id]: onlyDigits(e.target.value, 3) }))} /></div>)}
        <button className="btn sm" style={{ justifySelf: 'start' }} disabled={!chosen.length} onClick={() => window.print()}>
          <Icon name="print" size={16} />{t('اطبع')} ({n(chosen.length)})</button>
      </div>}
      {chosen.length > 0 && <div id="print-labels" className="label-sheet">
        {chosen.map((i, k) => <Label key={k} item={i} />)}
      </div>}
    </section>
  );
}

function Label({ item }: { item: Item }) {
  const t = useT();
  const bars = item.barcode ? code128Bars(item.barcode) : null;
  return (
    <div className="label">
      <b>{t(item.name)}</b>
      <span className="num">{money(item.price)}</span>
      {bars && <svg viewBox={`0 0 ${bars.width} 1`} preserveAspectRatio="none" className="label-bars" role="img" aria-label={item.barcode ?? ''}>
        <path d={bars.d} fill="#000" /></svg>}
      {item.barcode && <span className="num label-code" dir="ltr">{item.barcode}</span>}
    </div>
  );
}
