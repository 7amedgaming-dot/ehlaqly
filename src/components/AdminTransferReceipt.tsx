'use client';

import { useState } from 'react';
import { call } from '@/lib/sb';
import { isReceiptMime } from '@/lib/transfer-receipt';

export default function AdminTransferReceipt({ invoice }: { invoice: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const receipt = await call<{ mime: string; image: string } | null>('admin_subscription_receipt', { p_invoice: invoice });
      if (!receipt || !isReceiptMime(receipt.mime)) {
        setError('مفيش صورة تحويل مسجّلة للدفعة دي.');
        return;
      }
      setSrc(`data:${receipt.mime};base64,${receipt.image}`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return <div className="grid gap-2">
    <button type="button" className="btn sm ghost" disabled={busy} aria-expanded={!!src}
      onClick={() => { if (src) setSrc(null); else void open(); }}>
      {busy ? 'بنفتح الصورة…' : src ? 'اقفل صورة التحويل' : 'افتح صورة التحويل'}
    </button>
    {src && <a href={src} download="transfer-receipt.jpg" aria-label="نزّل صورة التحويل">
      {/* An authenticated data URL stays off external image servers. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="صورة إيصال تحويل الاشتراك" style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain' }} />
    </a>}
    {error && <p className="err small" role="alert">{error}</p>}
  </div>;
}
