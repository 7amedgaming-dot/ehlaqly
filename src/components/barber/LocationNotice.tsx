'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { sb } from '@/lib/sb';

/**
 * #310: a shop saved before the governorate and city list (location_status 'legacy', new branches too) asks its
 * owner to update the place. It goes away once the place is saved.
 */
export default function LocationNotice({ shopId, onOpen }: { shopId: string; onOpen: () => void }) {
  const t = useT();
  const [legacy, setLegacy] = useState(false);
  useEffect(() => {
    let live = true;
    void sb().from('shops').select('location_status').eq('id', shopId).maybeSingle()
      .then(({ data }) => { if (live) setLegacy((data as { location_status?: string } | null)?.location_status === 'legacy'); });
    return () => { live = false; };
  }, [shopId]);
  if (!legacy) return null;
  return (
    <div className="note warn" role="note">
      <Icon name="pin" size={18} />
      <span className="grid gap-2">
        <span>{t('برجاء تحديث موقع محلك على الخريطة عشان زباينك يقدروا يوصلولك بسهولة.')}</span>
        <button type="button" className="btn sm" onClick={onOpen}>{t('تحديث موقع المحل')}</button>
      </span>
    </div>
  );
}
