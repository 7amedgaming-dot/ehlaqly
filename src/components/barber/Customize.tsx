'use client';
import { useT } from '@/components/PrefsProvider';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { cairoDay, money, n } from './pos-lib';

export type Custom = { tier: number; hide: string[]; receipt_note: string };

/** The shop's look on the desk: sections the owner hid and the invoice line («محل كبير»). */
export function useCustom(shopId: string) {
  const [c, setC] = useState<Custom>({ tier: 3, hide: [], receipt_note: '' });
  const load = useCallback(() => call<Custom>('shop_custom_get', { p_shop: shopId }).then(setC).catch(() => {}), [shopId]);
  useEffect(() => { void load(); }, [load]);
  return { custom: c, reload: load };
}

/** The line printed at the bottom of every invoice (empty = the default thanks). */
export const ReceiptNote = createContext('');
export const useReceiptNote = () => useContext(ReceiptNote);
/** The line printed under the shop's name on every invoice («إعدادات الحسابات»). */
export const ReceiptHeader = createContext('');
export const useReceiptHeader = () => useContext(ReceiptHeader);

const SECTIONS: { k: string; label: string }[] = [
  { k: 'products', label: 'المنتجات' }, { k: 'drinks', label: 'المشروبات' }, { k: 'customers', label: 'الزباين' },
  { k: 'invoices', label: 'الفواتير' }, { k: 'services', label: 'الخدمات' }, { k: 'report', label: 'التقارير' },
  { k: 'queue', label: 'الدور والكراسي' }, { k: 'home', label: 'حلاقة في البيت' },
];
type Row = { barber: string; invoices: number; total: number; commission_pct: number | null; commission: number | null };

/** «محل كبير»: choose the sections, the invoice line, and see sales and commission per barber. */
export default function Customize({ shopId, owner, custom, onSaved }: { shopId: string; owner: boolean; custom: Custom; onSaved: () => void }) {
  const translate = useT();
  const [hide, setHide] = useState<string[]>(custom.hide);
  const [note, setNote] = useState(custom.receipt_note);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [range, setRange] = useState<'today' | 'month'>('month');
  useEffect(() => { setHide(custom.hide); setNote(custom.receipt_note); }, [custom]);
  useEffect(() => {
    if (!owner) return;
    const to = cairoDay();
    const from = range === 'today' ? to : to.slice(0, 8) + '01';
    call<Row[]>('shop_barber_report', { p_shop: shopId, p_from: from, p_to: to }).then(setRows).catch(() => setRows([]));
  }, [shopId, owner, range]);
  const save = async () => {
    setMsg(null);
    try { await call('shop_custom_set', { p_shop: shopId, p_hide: hide, p_receipt_note: note }); setMsg({ ok: true, t: 'اتحفظ.' }); onSaved(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  if (!owner) return <p className="note"><Icon name="alert" size={18} /><span>{translate('صاحب المحل بس اللي يغيّر التخصيص.')}</span></p>;
  return (
    <div className="grid gap-3">
      <h2 className="desk-h"><Icon name="sliders" size={22} />{translate('تخصيص المحل')}</h2>
      <section className="card grid gap-2">
        <b>{translate('الأقسام اللي تظهر')}</b>
        <span className="muted small">{translate('اخفي اللي مش بتستخدمه عشان الشاشة تبقى أبسط.')}</span>
        <div className="chips">
          {SECTIONS.map((s) => {
            const shown = !hide.includes(s.k);
            return <button key={s.k} className={`chip${shown ? ' on' : ''}`} aria-pressed={shown}
              onClick={() => setHide((h) => (shown ? [...h, s.k] : h.filter((x) => x !== s.k)))}>{shown ? <Icon name="check" size={14} /> : null}{s.label}</button>;
          })}
        </div>
      </section>
      <section className="card grid gap-2">
        <b>{translate('سطر آخر الفاتورة')}</b>
        <input className="input" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: نورتنا! الحلاقة العاشرة علينا" />
      </section>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      <button className="btn" onClick={save}>{translate('احفظ التخصيص')}</button>
      <section className="card grid gap-2">
        <div className="between"><b className="row"><Icon name="users" size={18} />{translate('كل حلاق')}</b>
          <div className="chips">{(['today', 'month'] as const).map((r) => <button key={r} className={`chip${range === r ? ' on' : ''}`} onClick={() => setRange(r)}>{r === 'today' ? translate('النهارده') : translate('الشهر ده')}</button>)}</div></div>
        {!rows ? <div className="empty">{translate('بنحسب...')}</div> : !rows.length ? <span className="muted small">مفيش فواتير في المدة دي. اختار الحلاق في «بيع» عشان يتحسب له.</span> : rows.map((r) => (
          <div key={r.barber} className="between">
            <span>{r.barber} <span className="muted small">· {n(r.invoices)}{' '}{translate('فاتورة')}</span></span>
            <span className="num small"><b>{money(r.total)}</b>{r.commission != null ? ` · عمولة ${n(r.commission_pct!)}% = ${money(r.commission)}` : ''}</span>
          </div>
        ))}
        <span className="muted small">{translate('نسبة كل حلاق بتتغيّر من «الفريق».')}</span>
      </section>
    </div>
  );
}
