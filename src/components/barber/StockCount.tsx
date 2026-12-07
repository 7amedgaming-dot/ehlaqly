'use client';
import { uiLocale } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';
import { askConfirm } from '@/components/Dialogs';
import { onlyDigits } from '@/lib/format';
import { price as money, n } from './pos-lib';

type Line = { item_id: string; name: string; unit_name: string; barcode: string | null; expected: number; counted: number | null; stock: number };
type Count = { id: string; status: 'open' | 'submitted' | 'approved' | 'cancelled'; note: string; created_at: string; lines: Line[]; counted_lines: number; diff_lines: number };
type Past = { id: string; status: 'approved' | 'cancelled'; created_at: string; decided_at: string | null; diff_lines: number };
type Valuation = { total_value: number; retail_value: number; units: number; low_count: number; no_cost_count: number;
  items: { id: string; name: string; unit_name: string; stock: number; avg_cost: number | null; value: number; no_cost: boolean }[] };

/** جرد المخزون: staff count what is on the shelf; the owner approves (the difference becomes a stock move) or cancels. */
export function StockCount({ shopId, owner }: { shopId: string; owner: boolean }) {
  const t = useT();
  const [data, setData] = useState<{ live: Count | null; history: Past[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const load = useCallback(() => call<{ live: Count | null; history: Past[] }>('stock_count_get', { p_shop: shopId })
    .then(setData).catch((e) => setErr((e as Error).message)), [shopId]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => {
    setErr(null); setBusy(true);
    try { await fn(); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (!data) return err ? <p className="err">{err}</p> : <Loading />;
  const c = data.live;
  const lines = c ? c.lines.filter((l) => !q || l.name.includes(q) || (l.barcode ?? '').includes(q)) : [];
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="chart" size={18} />{t('جرد المخزون')}</h3>
      {!c && <>
        <p className="small muted">{t('ابدأ جرد: بنصوّر المخزون دلوقتي، وانت تعدّ اللي على الرف. الفرق مش بيتسجل غير لما صاحب المحل يوافق.')}</p>
        <button className="btn sm" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => run(() => call('stock_count_start', { p_shop: shopId, p_note: '' }))}>{t('ابدأ جرد')}</button>
      </>}
      {c && <>
        <div className="between small"><span>{c.status === 'open' ? t('الجرد شغال') : t('مستني موافقة صاحب المحل')}</span>
          <span className="num">{n(c.counted_lines)} / {n(c.lines.length)} · {t('فيه فرق')} {n(c.diff_lines)}</span></div>
        {c.lines.length > 6 && <input className="input" placeholder={t('دوّر بالاسم أو الباركود')} aria-label={t('دوّر بالاسم أو الباركود')} value={q} onChange={(e) => setQ(e.target.value)} />}
        {lines.map((l) => <CountRow key={l.item_id} line={l} open={c.status === 'open'} onSave={(v) => run(() => call('stock_count_set', { p_count: c.id, p_item: l.item_id, p_counted: v }))} />)}
        <div className="chips">
          {c.status === 'open' && <button className="btn sm" disabled={busy || !c.counted_lines} onClick={() => run(() => call('stock_count_submit', { p_count: c.id }))}>{t('ابعت لصاحب المحل')}</button>}
          {owner && <button className="btn sm" disabled={busy || !c.counted_lines} onClick={async () => {
            if (!(await askConfirm(t('توافق على الجرد؟ الفرق هيتسجل في المخزون.')))) return;
            await run(() => call('stock_count_decide', { p_count: c.id, p_approve: true }));
          }}>{t('وافق على الجرد')}</button>}
          {owner && <button className="btn sm ghost" disabled={busy} onClick={async () => {
            if (!(await askConfirm(t('تلغي الجرد؟ مفيش حاجة هتتغير في المخزون.')))) return;
            await run(() => call('stock_count_decide', { p_count: c.id, p_approve: false }));
          }}>{t('الغي الجرد')}</button>}
        </div>
      </>}
      {err && <p className="err">{err}</p>}
      {data.history.length > 0 && <div className="grid gap-1">
        {data.history.map((h) => <div key={h.id} className={`between small${h.status === 'cancelled' ? ' voided' : ''}`}>
          <span>{new Date(h.created_at).toLocaleDateString(uiLocale())}</span>
          <span>{h.status === 'approved' ? t('{v0} · {v1} {v2}', { v0: t('اتوافق عليه'), v1: t('فيه فرق'), v2: n(h.diff_lines) }) : t('اتلغى')}</span></div>)}
      </div>}
    </section>
  );
}

function CountRow({ line, open, onSave }: { line: Line; open: boolean; onSave: (v: number | null) => void }) {
  const t = useT();
  const [v, setV] = useState(line.counted == null ? '' : String(line.counted));
  useEffect(() => { setV(line.counted == null ? '' : String(line.counted)); }, [line.counted]);
  const diff = line.counted == null ? null : line.counted - line.expected;
  return (
    <div className="between small">
      <span><b>{t(line.name)}</b> <span className="muted num">({n(line.expected)} {line.unit_name})</span>
        {diff ? <b className={`num ${diff > 0 ? 'pos-in' : 'pos-out'}`}> {diff > 0 ? '+' : ''}{n(diff)}</b> : null}</span>
      <input className="input num" style={{ maxWidth: '6rem' }} dir="ltr" inputMode="numeric" disabled={!open} value={v}
        aria-label={t(line.name)}
        onChange={(e) => setV(onlyDigits(e.target.value, 7))}
        onBlur={() => { const next = v === '' ? null : Number(v); if (next !== line.counted) onSave(next); }} />
    </div>
  );
}

/** قيمة المخزون بمتوسط التكلفة (owner only). */
export function StockValue({ shopId }: { shopId: string }) {
  const t = useT();
  const [v, setV] = useState<Valuation | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<Valuation>('inventory_valuation', { p_shop: shopId }).then(setV).catch((e) => setErr((e as Error).message)); }, [shopId]);
  if (err) return <p className="err">{err}</p>;
  if (!v) return null;
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="wallet" size={18} />{t('قيمة المخزون')}</h3>
      <div className="between"><span>{t('بمتوسط التكلفة')}</span><b className="num">{money(Number(v.total_value))}</b></div>
      <div className="between small"><span>{t('بسعر البيع')}</span><span className="num">{money(Number(v.retail_value))}</span></div>
      {v.no_cost_count > 0 && <p className="note warn small"><Icon name="alert" size={16} /><span>{t('أصناف من غير تكلفة')}: {n(v.no_cost_count)}</span></p>}
      {v.items.slice(0, 10).map((i) => <div key={i.id} className="between small"><span>{t(i.name)} <span className="muted num">× {n(i.stock)}</span></span>
        <span className="num">{i.no_cost ? '—' : money(Number(i.value))}</span></div>)}
    </section>
  );
}
