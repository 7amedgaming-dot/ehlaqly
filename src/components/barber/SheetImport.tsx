'use client';
import { useT } from '@/lib/prefs-context';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { readSheet, template, toRows, type ImportKind, type ImportRow } from '@/lib/sheet-import';

const LABEL: Record<ImportKind, string> = { service: 'الخدمات', product: 'المنتجات', drink: 'المشروبات', worker: 'الحلاقين' };

/** Saves one row through the same RPC as the screen (all rules stay in the database). */
function save(shopId: string, kind: ImportKind, r: ImportRow) {
  if (kind === 'service') return call('shop_service_add', { p_shop: shopId, p_name: r.name, p_price: r.price, p_duration: r.minutes });
  if (kind === 'worker') return call('shop_team_add', { p_shop: shopId, p_name: r.name });
  return call('shop_item_save', {
    p_shop: shopId, p_id: null, p_kind: kind, p_name: r.name, p_price: r.price, p_cost: r.cost ?? null,
    p_description: '', p_category: r.category ?? '', p_photo: null, p_track_stock: kind === 'product',
    p_low_stock: kind === 'product' ? 3 : 0, p_active: true, p_opening_stock: r.stock ?? 0,
  });
}

/**
 * «استيراد من Excel» (R9.16): pick an .xlsx or CSV, check the preview (bad rows are marked and skipped),
 * then add the good rows. A starter file shows the columns.
 */
export default function SheetImport({ shopId, kinds, onDone }: { shopId: string; kinds: ImportKind[]; onDone?: () => void }) {
  const t = useT();
  const [kind, setKind] = useState<ImportKind>(kinds[0]);
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [result, setResult] = useState<{ line: number; name: string; error?: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const good = rows?.filter((r) => !r.error) ?? [];

  const pick = async (f: File | undefined) => {
    setErr(null); setRows(null); setResult(null);
    if (!f) return;
    try {
      const list = toRows(await readSheet(f), kind);
      if (!list.length) throw new Error('الملف فاضي.');
      setRows(list);
    } catch (e) { setErr((e as Error).message); }
  };
  const run = async () => {
    setBusy(true); setErr(null);
    const out: { line: number; name: string; error?: string }[] = [];
    for (const r of good) {
      try { await save(shopId, kind, r); out.push({ line: r.line, name: r.name }); }
      catch (e) { out.push({ line: r.line, name: r.name, error: (e as Error).message }); }
    }
    setResult(out); setRows(null); setBusy(false); onDone?.();
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([template(kind)], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `ehlaqly-${kind}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="upload" size={22} />{t('استيراد من Excel')}</h2>
      <span className="muted small">{t('ضيف قايمة كاملة مرة واحدة من ملف Excel (.xlsx) أو CSV. هتشوف كل سطر قبل ما يتحفظ.')}</span>
      {kinds.length > 1 && (
        <div className="seg-tabs sm" role="tablist">
          {kinds.map((k) => <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''}
            onClick={() => { setKind(k); setRows(null); setResult(null); setErr(null); }}>{t(LABEL[k])}</button>)}
        </div>
      )}
      <div className="row flex-wrap gap-2">
        <label className="btn sm ghost"><Icon name="upload" size={16} />{t('اختار الملف')}
          <input type="file" hidden accept=".xlsx,.csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); }} /></label>
        <button type="button" className="link-btn small" onClick={download}>{t('نزّل ملف جاهز تملاه')}</button>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      {rows && (
        <>
          <div className="table-wrap" tabIndex={0}>
            <table className="small">
              <thead><tr><th>#</th><th>{t('الاسم')}</th>{kind !== 'worker' && <th>{t('السعر')}</th>}{kind === 'service' && <th>{t('المدة')}</th>}
                {(kind === 'product' || kind === 'drink') && <><th>{t('التكلفة')}</th><th>{t('الكمية')}</th></>}<th /></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.line} className={r.error ? 'muted' : ''}>
                  <td className="num">{r.line}</td><td>{r.name || '—'}</td>
                  {kind !== 'worker' && <td className="num">{r.price ?? '—'}</td>}
                  {kind === 'service' && <td className="num">{r.minutes ?? '—'}</td>}
                  {(kind === 'product' || kind === 'drink') && <><td className="num">{r.cost ?? '—'}</td><td className="num">{r.stock ?? '—'}</td></>}
                  <td>{r.error ? <span className="err">{r.error}</span> : <Icon name="check" size={16} />}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="row gap-2">
            <button type="button" className="btn sm" disabled={busy || !good.length} onClick={() => void run()}>
              {busy ? t('بنضيف...') : t('ضيف {length} من {length2}', { length: good.length, length2: rows.length })}</button>
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => setRows(null)}>{t('إلغاء')}</button>
          </div>
        </>
      )}
      {result && (
        <div className="note ok grid gap-1" role="status">
          <span>{t('اتضاف')} {result.filter((r) => !r.error).length} {t('من')} {result.length}.</span>
          {result.filter((r) => r.error).map((r) => <span key={r.line} className="err small">{t('سطر')} {r.line} ({t(r.name)}): {r.error}</span>)}
        </div>
      )}
    </section>
  );
}
