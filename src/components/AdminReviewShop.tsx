'use client';
import { useT } from '@/components/PrefsProvider';
import { askText } from '@/components/Dialogs';
import { call } from '@/lib/sb';

export type ReviewStatus = 'held' | 'refused' | 'resubmitted' | null;
export const REVIEW_LABEL: Record<Exclude<ReviewStatus, null>, string> = {
  held: 'موقوف مؤقتًا', refused: 'مرفوض', resubmitted: 'صاحبه عدّل وبعته تاني',
};

/**
 * Admin: hold or refuse a shop with a reason the owner sees (R9.12). The owner gets a notification,
 * fixes the shop and sends it back; activating it (admin_set_verified) clears the reason.
 */
export default function AdminReviewShop({ shop, onDone, onError }: { shop: string; onDone: () => void; onError: (m: string) => void }) {
  const t = useT();
  const review = async (action: 'hold' | 'refuse') => {
    const why = await askText(action === 'hold'
      ? t('ليه هتوقف المحل مؤقتًا؟ صاحب المحل هيشوف السبب ده.')
      : t('ليه المحل مرفوض؟ صاحب المحل هيشوف السبب ده.'), { ok: action === 'hold' ? t('وقّفه') : t('ارفضه') });
    if (why === null) return;
    try { await call('admin_review_shop', { p_shop: shop, p_action: action, p_reason: why }); onDone(); }
    catch (e) { onError((e as Error).message); }
  };
  return (
    <>
      <button type="button" className="chip danger" onClick={() => review('hold')}>{t('وقّفه بسبب')}</button>
      <button type="button" className="chip danger" onClick={() => review('refuse')}>{t('ارفضه بسبب')}</button>
    </>
  );
}
