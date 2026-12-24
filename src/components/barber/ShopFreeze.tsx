'use client';
// The shop rules froze this shop (AC-05): why, and what the owner can do. Shown inside the «not visible» note.
import { askText } from '@/components/Dialogs';
import { useT } from '@/lib/prefs-context';
import type { HomeStatus } from '@/components/barber/home-lib';
import type { Act } from '@/components/barber/desk/useDesk';

export default function ShopFreeze({ shop, freeze, act, onDone }: { shop: string; freeze: NonNullable<HomeStatus['freeze']>; act: Act; onDone: () => void }) {
  const t = useT();
  const lift = async () => { if (await act('shop_freeze_lift', { p_shop: shop }, t('المحل رجع ظاهر للزباين.'))) onDone(); };
  const appeal = async () => {
    const text = (await askText(t('اكتب لإدارة احلقلي إيه اللي حصل'), { ok: t('ابعت'), required: true }))?.trim();
    if (text && await act('shop_freeze_appeal', { p_shop: shop, p_text: text }, t('كلامك وصل لإدارة احلقلي.'))) onDone();
  };
  return (
    <span className="grid gap-1">
      <span>{freeze.kind === 'quiet' ? t('محدش من المحل فتح التطبيق من {n} يوم.', { n: freeze.days ?? 0 })
        : t('{missed} من {asked} طلب عدّى وقتهم من غير رد.', { missed: freeze.missed ?? 0, asked: freeze.asked ?? 0 })}{' '}
        {t('حجوزاتك واشتراكك زي ما هم.')}</span>
      {freeze.can_lift ? <button type="button" className="btn sm" style={{ width: 'auto', justifySelf: 'start' }} onClick={() => void lift()}>{t('أنا موجود، رجّع المحل')}</button>
        : <>
          <span>{freeze.appeal ? t('كلامك وصل، وإدارة احلقلي بتراجعه.') : t('إدارة احلقلي لازم تراجع المحل قبل ما يرجع.')}</span>
          <button type="button" className="btn sm ghost" style={{ width: 'auto', justifySelf: 'start' }} onClick={() => void appeal()}>{t(freeze.appeal ? 'عدّل كلامك' : 'اطلب مراجعة')}</button>
        </>}
    </span>
  );
}
