'use client';
import { useT } from '@/lib/prefs-context';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { cairoDay, price as money, n } from './pos-lib';

export type Custom = { tier: number; hide: string[]; receipt_note: string };

/** The shop's look on the desk: sections the owner hid and the invoice line («محل كبير»). */
export function useCustom(shopId: string) {
  const [c, setC] = useState<Custom>({ tier: 3, hide: [], receipt_note: '' });
  // a reply without a list of hidden sections must not take the whole desk down
  const load = useCallback(() => call<Partial<Custom> | null>('shop_custom_get', { p_shop: shopId })
    .then((x) => setC({ tier: 3, receipt_note: '', ...(x && !Array.isArray(x) ? x : {}), hide: Array.isArray(x?.hide) ? x.hide : [] }))
    .catch(() => {}), [shopId]);
  useEffect(() => { void load(); }, [load]);
  return { custom: c, reload: load };
}

/** The line printed at the bottom of every invoice (empty = the default thanks). */
export const ReceiptNote = createContext('');
export const useReceiptNote = () => useContext(ReceiptNote);
/** The line printed under the shop's name on every invoice («إعدادات الحسابات»). */
export const ReceiptHeader = createContext('');
export const useReceiptHeader = () => useContext(ReceiptHeader);
/** The shop's receipt settings (R15.2, R15.3): address, closing message, paper (58 / 80 mm / A4). */
type ReceiptLook = { address: string; footer: string; paper: '58' | '80' | 'a4' };
export const ReceiptSettings = createContext<ReceiptLook>({ address: '', footer: '', paper: '80' });
export const useReceiptSettings = () => useContext(ReceiptSettings);

const SECTIONS: { k: string; label: string }[] = [
  { k: 'products', label: 'المنتجات' }, { k: 'drinks', label: 'المشروبات' }, { k: 'customers', label: 'الزباين' },
  { k: 'invoices', label: 'الفواتير' }, { k: 'services', label: 'الخدمات' }, { k: 'report', label: 'التقارير' },
  { k: 'queue', label: 'الدور والكراسي' },
];
export type BarberRow = { barber: string; invoices: number; total: number; commission_pct: number | null; commission: number | null };

/** «محل كبير»: choose the sections, the invoice line, and see sales and commission per barber. `preview` rows: nothing is read or saved. */
export default function Customize({ shopId, owner, custom, onSaved, preview }: { shopId: string; owner: boolean; custom: Custom; onSaved: () => void; preview?: BarberRow[] }) {
  const t = useT();
  const [hide, setHide] = useState<string[]>(custom.hide);
  const [note, setNote] = useState(custom.receipt_note);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [rows, setRows] = useState<BarberRow[] | null>(preview ?? null);
  const [range, setRange] = useState<'today' | 'month'>('month');
  useEffect(() => { setHide(custom.hide); setNote(custom.receipt_note); }, [custom]);
  useEffect(() => {
    if (!owner || preview) return;
    const to = cairoDay();
    const from = range === 'today' ? to : to.slice(0, 8) + '01';
    call<BarberRow[]>('shop_barber_report', { p_shop: shopId, p_from: from, p_to: to }).then(setRows).catch(softFail(setRows, []));
  }, [shopId, owner, range, preview]);
  const save = async () => {
    setMsg(null);
    if (preview) return;
    try { await call('shop_custom_set', { p_shop: shopId, p_hide: hide, p_receipt_note: note }); setMsg({ ok: true, t: t('اتحفظ.') }); onSaved(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  if (!owner) return <p className="note"><Icon name="alert" size={18} /><span>{t('صاحب المحل بس اللي يغيّر التخصيص.')}</span></p>;
  return (
    <div className="grid gap-3">
      <h2 className="desk-h"><Icon name="sliders" size={22} />{t('تخصيص المحل')}</h2>
      <section className="card grid gap-2">
        <b>{t('الأقسام اللي تظهر')}</b>
        <span className="muted small">{t('اخفي اللي مش بتستخدمه عشان الشاشة تبقى أبسط.')}</span>
        <div className="chips">
          {SECTIONS.map((s) => {
            const shown = !hide.includes(s.k);
            return <button key={s.k} className={`chip${shown ? ' on' : ''}`} aria-pressed={shown}
              onClick={() => setHide((h) => (shown ? [...h, s.k] : h.filter((x) => x !== s.k)))}>{shown ? <Icon name="check" size={14} /> : null}{t(s.label)}</button>;
          })}
        </div>
      </section>
      <section className="card grid gap-2">
        <b>{t('سطر آخر الفاتورة')}</b>
        <input className="input" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('مثلاً: نورتنا! الحلاقة العاشرة علينا')} aria-label={t('مثلاً: نورتنا! الحلاقة العاشرة علينا')} />
      </section>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      <button className="btn" onClick={save} disabled={!!preview}>{t('احفظ التخصيص')}</button>
      <section className="card grid gap-2">
        <div className="between"><b className="row"><Icon name="users" size={18} />{t('كل حلاق')}</b>
          <div className="chips">{(['today', 'month'] as const).map((r) => <button key={r} className={`chip${range === r ? ' on' : ''}`} onClick={() => setRange(r)}>{r === 'today' ? t('النهارده') : t('الشهر ده')}</button>)}</div></div>
        {!rows ? <div className="empty">{t('بنحسب...')}</div> : !rows.length ? <span className="muted small">{t('مفيش فواتير في المدة دي. اختار الحلاق في «بيع» عشان يتحسب له.')}</span> : rows.map((r) => (
          <div key={r.barber} className="between">
            <span>{r.barber} <span className="muted small">· {n(r.invoices)} {t('فاتورة')}</span></span>
            <span className="num small"><b>{money(r.total)}</b>{r.commission != null ? t(' · عمولة {v0}% = {v1}', { v0: n(r.commission_pct!), v1: money(r.commission) }) : ''}</span>
          </div>
        ))}
        <span className="muted small">{t('نسبة كل حلاق بتتغيّر من «الفريق».')}</span>
      </section>
    </div>
  );
}
