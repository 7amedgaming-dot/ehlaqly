'use client';
import { useState } from 'react';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import { shrink } from '@/lib/shrink-photo';
import { RECEIPT_MAX, isReceiptMime } from '@/lib/transfer-receipt';

const base64 = (image: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('مقدرناش نقرأ الصورة.'));
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.readAsDataURL(image);
});

/** One expense's private receipt picture: open it, add it, or replace it. A voided expense is view only. */
export default function AdminExpenseReceipt({ expense, has, locked, onChange }: { expense: string; has: boolean; locked: boolean; onChange: () => void }) {
  const t = useT();
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const open = () => run(async () => {
    const r = await call<{ mime: string; image: string } | null>('admin_expense_receipt', { p_expense: expense });
    if (!r?.image || !isReceiptMime(r.mime)) throw new Error('مفيش إيصال للمصروف ده.');
    setSrc(`data:${r.mime};base64,${r.image}`);
  });
  const upload = (file: File) => run(async () => {
    if (!isReceiptMime(file.type)) throw new Error('اختار صورة JPG أو PNG.');
    if (file.size > 15 * RECEIPT_MAX) throw new Error('الصورة كبيرة. اختار صورة أصغر.');
    const image = await shrink(file, 1800).catch(() => { throw new Error('مقدرناش نفتح الصورة. جرّب صورة تانية.'); });
    if (image.size > RECEIPT_MAX) throw new Error('الصورة كبيرة. اختار صورة أصغر.');
    await call('admin_expense_receipt_set', { p_expense: expense, p_mime: image.type, p_image: await base64(image) });
    setSrc(null);
    onChange();
  });
  if (!has && locked) return null;
  return (
    <div className="grid gap-1">
      <div className="row flex-wrap">
        {has && <button type="button" className="btn sm ghost" disabled={busy} aria-expanded={!!src} onClick={() => { if (src) setSrc(null); else void open(); }}>
          {src ? t('اقفل الإيصال') : t('شوف الإيصال')}</button>}
        {!locked && <label className="field small">{has ? t('غيّر الإيصال') : t('ضيف إيصال')}
          <input className="input" type="file" accept="image/jpeg,image/png" disabled={busy}
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file); }} /></label>}
      </div>
      {busy && <span className="small muted" role="status">{t('لحظة...')}</span>}
      {src && <a href={src} download="expense-receipt" aria-label={t('نزّل الإيصال')}>
        {/* An authenticated data URL stays off external image servers. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={t('صورة إيصال المصروف')} style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain' }} /></a>}
      {error && <p className="err small" role="alert">{t(error)}</p>}
    </div>
  );
}
