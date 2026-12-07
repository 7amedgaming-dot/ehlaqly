'use client';
import { useT } from '@/components/PrefsProvider';

import { useState } from 'react';
import { call } from '@/lib/sb';
import { isReceiptMime } from '@/lib/transfer-receipt';

export default function AdminTransferReceipt({ invoice }: { invoice: string }) {
  const t = useT();
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const receipt = await call<{ mime: string; image?: string; erased_at?: string } | null>('admin_subscription_receipt', { p_invoice: invoice });
      if (receipt?.erased_at) {
        setError(t('الصورة اتمسحت بعد مدة الاحتفاظ.'));
        return;
      }
      if (!receipt?.image || !isReceiptMime(receipt.mime)) {
        setError(t('مفيش صورة تحويل مسجّلة للدفعة دي.'));
        return;
      }
      setSrc(`data:${receipt.mime};base64,${receipt.image}`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return <div className="grid gap-2">
    <button type="button" className="btn sm ghost" disabled={busy} aria-expanded={!!src}
      onClick={() => { if (src) setSrc(null); else void open(); }}>
      {busy ? t('بنفتح الصورة…') : src ? t('اقفل صورة التحويل') : t('افتح صورة التحويل')}
    </button>
    {src && <a href={src} download="transfer-receipt.jpg" aria-label={t('نزّل صورة التحويل')}>
      {/* An authenticated data URL stays off external image servers. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={t('صورة إيصال تحويل الاشتراك')} style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain' }} />
    </a>}
    {error && <p className="err small" role="alert">{error}</p>}
  </div>;
}
