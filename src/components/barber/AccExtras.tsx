'use client';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useEffect, useState } from 'react';
import { softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { askText } from '@/components/Dialogs';
import { call, sb } from '@/lib/sb';
import { fmt } from './acc-lib';
import { cairoDay, n } from './pos-lib';

type Msg = { ok: boolean; t: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p className={m.ok ? 'note ok' : 'err'} role="status">{m.t}</p> : null);

/** «شكل الفاتورة» (R15.2, R15.3): the first line, the address, the closing message and the paper. */
export function ReceiptLookBox({ shopId }: { shopId: string }) {
  const t = useT();
  const [st, setSt] = useState<{ receipt_header: string; receipt_address: string; receipt_footer: string; paper: string } | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => { void call<typeof st>('acc_settings_get', { p_shop: shopId }).then(setSt).catch(softFail(setSt, null)); }, [shopId]);
  if (!st) return null;
  const save = async () => {
    setMsg(null);
    try { setSt(await call<typeof st>('acc_receipt_set', { p_shop: shopId, p_header: st.receipt_header, p_address: st.receipt_address, p_footer: st.receipt_footer, p_paper: st.paper })); setMsg({ ok: true, t: t('اتحفظ. الفواتير الجاية هتطلع كده.') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="print" size={18} />{t('شكل الفاتورة')}</h3>
      <label className="field"><span className="small muted">{t('سطر أول الفاتورة')}</span><input className="input" maxLength={120} value={st.receipt_header} onChange={(e) => setSt({ ...st, receipt_header: e.target.value })} placeholder={t('مثلاً: سجل تجاري 12345')} /></label>
      <label className="field"><span className="small muted">{t('العنوان')}</span><input className="input" maxLength={120} value={st.receipt_address} onChange={(e) => setSt({ ...st, receipt_address: e.target.value })} placeholder={t('مثلاً: ١٢ شارع التحرير، الدقي')} /></label>
      <label className="field"><span className="small muted">{t('رسالة آخر الفاتورة')}</span><input className="input" maxLength={120} value={st.receipt_footer} onChange={(e) => setSt({ ...st, receipt_footer: e.target.value })} placeholder={t('شكرًا لزيارتك')} /></label>
      <div className="chips" role="radiogroup" aria-label={t('مقاس الورق')}>
        {([['58', 'طابعة ٥٨ مم'], ['80', 'طابعة ٨٠ مم'], ['a4', 'ورق A4']] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={st.paper === k} className={`chip${st.paper === k ? ' on' : ''}`} onClick={() => setSt({ ...st, paper: k })}>{l}</button>))}
      </div>
      <button className="btn sm" onClick={() => void save()}>{t('احفظ')}</button>
      <Note m={msg} />
    </section>
  );
}

type Promo = { id: string; code: string; kind: 'pct' | 'amount'; value: number; expires_at: string; max_uses: number | null; used: number; active: boolean };

/** «الخصم وأكواد الخصم» (R14.5): the staff cap, and the shop's own promo codes. */
export function DiscountBox({ shopId }: { shopId: string }) {
  const t = useT();
  const [cap, setCap] = useState('');
  const [list, setList] = useState<Promo[]>([]);
  const [f, setF] = useState({ code: '', kind: 'pct' as 'pct' | 'amount', value: '', days: '30', uses: '' });
  const [msg, setMsg] = useState<Msg>(null);
  const load = useCallback(async () => {
    try {
      const s = await call<{ max_discount_pct: number }>('acc_settings_get', { p_shop: shopId }); setCap(String(s.max_discount_pct));
      setList(await call<Promo[]>('shop_promos_list', { p_shop: shopId }));
    } catch { /* not the owner */ }
  }, [shopId]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } };
  const digits = (v: string, max = 6) => v.replace(/[^\d]/g, '').slice(0, max);
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="gift" size={18} />{t('الخصم وأكواد الخصم')}</h3>
      <label className="between small"><span>{t('أقصى خصم للكاشير والحلاق (٪ من الفاتورة)')}</span>
        <span className="row"><input className="input num" dir="ltr" inputMode="numeric" style={{ maxWidth: 80 }} value={cap} onChange={(e) => setCap(digits(e.target.value, 3))} aria-label={t('أقصى خصم')} />
          <button className="btn sm" style={{ width: 'auto' }} onClick={() => void run(() => call('acc_set_discount_limit', { p_shop: shopId, p_pct: Number(cap || 0) }), t('اتحفظ.'))}>{t('احفظ')}</button></span></label>
      <span className="muted small">{t('إنت والمدير مالكوش حد. ١٠٠ = من غير حد.')}</span>
      <hr />
      <div className="two-inputs">
        <input className="input" dir="ltr" maxLength={20} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') })} placeholder={t('الكود (EID20)')} aria-label={t('الكود')} />
        <input className="input num" dir="ltr" inputMode="numeric" value={f.value} onChange={(e) => setF({ ...f, value: digits(e.target.value) })} placeholder={f.kind === 'pct' ? t('النسبة ٪') : t('المبلغ')} aria-label={t('القيمة')} />
      </div>
      <div className="chips">
        <button type="button" className={`chip${f.kind === 'pct' ? ' on' : ''}`} onClick={() => setF({ ...f, kind: 'pct' })}>{t('نسبة')}</button>
        <button type="button" className={`chip${f.kind === 'amount' ? ' on' : ''}`} onClick={() => setF({ ...f, kind: 'amount' })}>{t('مبلغ')}</button>
      </div>
      <div className="two-inputs">
        <label className="field"><span className="small muted">{t('شغال كام يوم')}</span><input className="input num" dir="ltr" inputMode="numeric" value={f.days} onChange={(e) => setF({ ...f, days: digits(e.target.value, 3) })} /></label>
        <label className="field"><span className="small muted">{t('كام مرة (فاضي = من غير حد)')}</span><input className="input num" dir="ltr" inputMode="numeric" value={f.uses} onChange={(e) => setF({ ...f, uses: digits(e.target.value, 5) })} /></label>
      </div>
      <button className="btn sm" disabled={f.code.length < 3 || !f.value} onClick={() => void run(() => call('shop_promo_save', {
        p_shop: shopId, p_code: f.code, p_kind: f.kind, p_value: Number(f.value), p_expires: new Date(Date.now() + Number(f.days || 1) * 86400000).toISOString(),
        p_max_uses: f.uses ? Number(f.uses) : null,
      }).then(() => setF({ ...f, code: '', value: '' })), t('الكود اتحفظ.'))}>{t('احفظ الكود')}</button>
      {list.map((p) => (
        <div key={p.id} className="between small">
          <span dir="ltr" className="num">{p.code}</span>
          <span>{p.kind === 'pct' ? t('{v0}٪', { v0: n(p.value) }) : t('{v0} ج', { v0: n(p.value) })} {t('· لحد')} {p.expires_at.slice(0, 10)} {t('· اتستخدم')} {n(p.used)}{p.max_uses ? t(' من {v0}', { v0: n(p.max_uses) }) : ''}</span>
          <button className={`chip${p.active ? ' on' : ''}`} onClick={() => void run(() => call('shop_promo_set_active', { p_shop: shopId, p_code: p.code, p_active: !p.active }), t('اتحفظ.'))}>{p.active ? t('شغّال') : t('واقف')}</button>
        </div>
      ))}
      <Note m={msg} />
    </section>
  );
}

type Periods = { closed_until: string | null; history: { until: string; note: string; closed_at: string; closed_by: string | null; reopened_at: string | null; reopen_reason: string | null }[] };

/** «قفل الفترات» (R16.6): close every day up to a past day; reopening needs a reason. */
export function PeriodsBox({ shopId }: { shopId: string }) {
  const t = useT();
  const [p, setP] = useState<Periods | null>(null);
  const yesterday = new Date(Date.parse(cairoDay()) - 86400000).toISOString().slice(0, 10);
  const [until, setUntil] = useState(yesterday);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => { void call<Periods>('acc_periods', { p_shop: shopId }).then(setP).catch(softFail(setP, null)); }, [shopId]);
  if (!p) return null;
  const close = async () => {
    setMsg(null);
    try { setP(await call<Periods>('acc_close_period', { p_shop: shopId, p_until: until, p_note: '' })); setMsg({ ok: true, t: t('اتقفل لحد {until}. أي تصحيح بعد كده يتسجل بتاريخ النهارده.', { until }) }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const reopen = async () => {
    const why = await askText(t('ليه هتفتح الفترة؟'), { ok: t('افتحها') });
    if (!why) return;
    try { setP(await call<Periods>('acc_reopen_period', { p_shop: shopId, p_reason: why })); setMsg({ ok: true, t: t('اتفتحت.') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="lock" size={18} />{t('قفل الفترات')}</h3>
      <span className="small">{p.closed_until ? t('مقفول لحد {closed_until}: محدش يقدر يضيف أو يلغي أو يعدّل حاجة قبل اليوم ده.', { closed_until: p.closed_until }) : t('مفيش فترة مقفولة.')}</span>
      <div className="two-inputs">
        <input className="input num" type="date" max={yesterday} value={until} onChange={(e) => e.target.value && setUntil(e.target.value)} aria-label={t('اقفل لحد')} />
        <button className="btn sm" onClick={() => void close()}>{t('اقفل لحد اليوم ده')}</button>
      </div>
      {p.closed_until && <button className="btn ghost sm" onClick={() => void reopen()}>{t('افتح آخر قفلة')}</button>}
      {p.history.slice(0, 5).map((h, i) => (
        <span key={i} className="small muted">{t('لحد')} {h.until} · {h.closed_by ?? ''}{h.reopened_at ? t(' · اتفتحت: {v0}', { v0: h.reopen_reason ?? '' }) : ''}</span>
      ))}
      <Note m={msg} />
    </section>
  );
}

/** R16.2 a photo of an expense's bill: uploaded like the shop photos (owner check on the server). */
export async function attachExpensePhoto(shopId: string, expenseId: string, file: File) {
  const { data } = await sb().auth.getSession();
  const body = new FormData();
  body.append('shop', shopId);
  body.append('file', file, file.name || 'bill.jpg');
  const res = await fetch('/api/shop-photo', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token}` }, body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'مقدرناش نرفع الصورة.');
  await call('acc_expense_attach', { p_expense: expenseId, p_url: j.url });
}

export type Summary = { sales: number; cogs: number; goods_cost?: number; services_cost?: number; gross: number; expenses: number; expenses_pending: number; staff: number; net: number; received: number; tips: number; debts: number };

/** R16.3 profit after goods, expenses and staff; and next to it what came in and what is still owed. */
export function SummaryCard({ s, d }: { s: Summary; d: number }) {
  const t = useT();
  const row = (l: string, v: number, cls = '') => <div className="between"><span>{l}</span><span className={`num ${cls}`}>{fmt(v, d)}</span></div>;
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="chart" size={18} />{t('الربح الصافي')}</h3>
      {row('المبيعات (بعد الخصم والمرتجع)', s.sales, 'pos-in')}
      {row('تكلفة المنتجات اللي اتباعت', -(s.goods_cost ?? s.cogs), 'pos-out')}
      {(s.services_cost ?? 0) > 0 && row('تكلفة الخدمات (اللي كتبتها)', -(s.services_cost ?? 0), 'pos-out')}
      {row('مجمل الربح', s.gross)}
      {row('المصاريف', -s.expenses, 'pos-out')}
      {s.expenses_pending > 0 && row('مصاريف شهرية مستنية مراجعتك', -s.expenses_pending, 'pos-out')}
      {row('الحلاقين (قبض وسلف)', -s.staff, 'pos-out')}
      <hr />
      <div className="between receipt-total"><b>{t('الربح الصافي')}</b><b className={`num ${s.net < 0 ? 'pos-out' : ''}`}>{fmt(s.net, d)}</b></div>
      {row('الفلوس اللي دخلت فعلًا', s.received)}
      {row('آجل لسه على الزباين', s.debts)}
      {s.tips > 0 && row('بقشيش (برا الحساب)', s.tips)}
    </section>
  );
}

/** R16.5 an Excel file (SpreadsheetML: Excel opens it as a sheet, Arabic included). */
export function downloadXls(name: string, rows: Record<string, unknown>[], cols: { key: string; label: string }[]) {
  const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cell = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))
    ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>` : `<Cell><Data ss:Type="String">${esc(v)}</Data></Cell>`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>`
    + `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`
    + `<Worksheet ss:Name="Ehlaqly" ss:RightToLeft="1"><Table>`
    + `<Row>${cols.map((c) => cell(c.label)).join('')}</Row>`
    + rows.map((r) => `<Row>${cols.map((c) => cell(r[c.key])).join('')}</Row>`).join('')
    + `</Table></Worksheet></Workbook>`;
  const url = URL.createObjectURL(new Blob([xml], { type: 'application/vnd.ms-excel' }));
  const a = document.createElement('a');
  a.href = url; a.download = name.endsWith('.xls') ? name : `${name}.xls`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
