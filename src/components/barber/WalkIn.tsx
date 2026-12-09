'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import { UNDO_MS } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import type { DeskInfo } from './ReceiptDesk';

const n = (x: number) => x.toLocaleString(uiLocale());

/**
 * «+ زبون دخل» (U-1.1): a customer who walked in, recorded in two taps (the service → done). It is a
 * receipt from «الشارع», so it shows in today's and this month's numbers but never counts on the plan
 * (receipts are the shop's own book-keeping). «تراجع» voids the last one.
 */
export default function WalkIn({ shopId, info, onChange }: { shopId: string; info: DeskInfo | null; onChange: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ id: string; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!last) return; const id = setTimeout(() => setLast(null), UNDO_MS); return () => clearTimeout(id); }, [last]);
  const offered = (info?.services ?? []).filter((s) => s.offered && s.price > 0);
  if (!offered.length) return null;
  const add = async (s: { name: string; price: number }) => {
    setBusy(true); setErr(null);
    try {
      const r = await call<{ id: string }>('shop_receipt_create', { p_shop: shopId, p_items: [{ name: s.name, price: s.price }], p_source: 'street' });
      setLast({ id: r.id, name: s.name }); onChange();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  const undo = async () => {
    if (!last) return;
    setBusy(true);
    try { await call('shop_receipt_delete', { p_receipt: last.id }); setLast(null); onChange(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="plus" size={22} />{t('زبون دخل')}</h2>
      <span className="muted small">{t('دوس على الخدمة اللي عملتها، وبتتسجل في أرقامك. مش بتتحسب على الباقة.')}</span>
      <div className="row flex-wrap">
        {offered.map((s) => (
          <button key={s.key} type="button" className="chip" disabled={busy} onClick={() => add(s)}>{t(s.name)} · <span className="num">{n(s.price)}</span> {t('ج')}</button>
        ))}
      </div>
      {last && <p className="note ok" role="status"><span className="flex-1">{t('اتسجل:')} {t(last.name)}.</span><button className="btn sm ghost" disabled={busy} onClick={undo}>{t('تراجع')}</button></p>}
      {err && <p className="err">{err}</p>}
    </section>
  );
}
