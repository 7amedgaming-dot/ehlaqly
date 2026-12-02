'use client';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';
import type { ShopIdentity } from '@/components/barber/ShopContact';

/**
 * The owner's side of a review (R9.12): the team's reason for holding or refusing the shop, and
 * «ابعته للمراجعة تاني» once it is fixed. After that it waits for the team, who get a notification.
 */
export default function ShopReview({ shop, identity, onEdit, onSent }: {
  shop: string; identity: ShopIdentity; onEdit: () => void; onSent: () => void;
}) {
  const t = useT();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (identity.status === 'resubmitted') {
    return <div className="note"><Icon name="clock" size={18} /><span>{t('بعت المحل للمراجعة. فريق احلقلي هيراجعه ويرد عليك.')}</span></div>;
  }
  const send = async () => {
    setBusy(true); setErr(null);
    try { await call('shop_resubmit', { p_shop: shop, p_note: note }); setNote(''); onSent(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="note warn grid gap-2">
      <b>{identity.status === 'refused' ? t('المحل اترفض') : t('المحل اتوقف مؤقتًا')}</b>
      {identity.reason && <span>{t('السبب:')} {identity.reason}</span>}
      <span className="small">{t('عدّل اللي محتاج، وبعدها ابعت المحل للمراجعة تاني.')}</span>
      <button type="button" className="link-btn" onClick={onEdit}>{t('بيانات المحل')}</button>
      <label className="field"><span className="small">{t('ردك على فريق احلقلي (اختياري)')}</span>
        <textarea className="input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {err && <span className="err small" role="alert">{t(err)}</span>}
      <button type="button" className="btn sm" disabled={busy} onClick={() => void send()}>{busy ? t('لحظة...') : t('ابعت المحل للمراجعة تاني')}</button>
    </div>
  );
}
