import type { ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { Loading } from '@/components/ui';
import { AccountDisclosure, AccountRow, AccountSection } from '@/components/AccountMenu';
import type { Go } from '@/components/barber/Dashboard';
import { canPreviewPromotion } from '@/lib/promotion-catalog';
import { useT } from '@/lib/prefs-context';
import type { MyShop } from './types';

const PromotionCatalog = dynamic(() => import('@/components/barber/PromotionCatalog'), { loading: () => <Loading inline /> });
const MarketingCatalog = dynamic(() => import('@/components/barber/MarketingCatalog'), { loading: () => <Loading inline /> });

/** «المزيد» → the account part: my data, the plan, marketing, then the app settings and sign-out. */
export function DeskAccountMenu({ shop, ios, show, shopSection, devices, share, tools }: {
  shop: MyShop; ios: boolean | null; show: (k: Go) => boolean; shopSection: (k: string) => () => void;
  devices: ReactNode; share: ReactNode; tools: ReactNode;
}) {
  const t = useT();
  return (
    <>
      <AccountSection title={t('حسابي')}>
        {show('shop') && <AccountRow icon="user" label={t('بياناتي الشخصية')} onClick={shopSection('me')} />}
        {show('shop') && <AccountRow icon="store" label={t('بيانات المحل')} onClick={shopSection('info')} />}
        {devices}
      </AccountSection>
      {shop.owner && show('shop') && <AccountSection title={t('الحساب والاشتراك')}>
        <AccountRow icon="wallet" label={t('الاشتراك')} onClick={shopSection('plan')} />
        {share}
      </AccountSection>}
      {shop.owner && !ios && <AccountSection title={t('التسويق والنمو')}>
        <AccountDisclosure icon="star" label={t('التسويق')} lazy><MarketingCatalog key={shop.id} shopId={shop.id} /></AccountDisclosure>
        {ios === false && canPreviewPromotion(shop.owner, shop.plan, ios) && <AccountDisclosure icon="shield" label={t('وثّق وروّج لمحلك')} lazy><PromotionCatalog key={shop.id} shopId={shop.id} /></AccountDisclosure>}
      </AccountSection>}
      {tools}
    </>
  );
}
