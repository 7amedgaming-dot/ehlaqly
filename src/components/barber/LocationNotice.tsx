'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { sb } from '@/lib/sb';

const HIDDEN = ['invalid', 'mismatch', 'missing', 'review'];
const ISSUE_CODES = /^[a-z_]+$/;   // location_note holds an issue code (audit) or the team's reason (Arabic text)
const laterKey = (shop: string) => `ehlaqly:location-later:${shop}`;

/**
 * Location System 2.0: the owner is asked to confirm the shop's place when it is unverified (legacy) or was found
 * wrong (invalid / mismatch / missing), with «تحديث عنوان وموقع المحل» or «لاحقًا» (asked again the next day).
 * While a place is hidden the shop is out of the customer search and online booking; the desk, POS and accounts work.
 * A place waiting for the team's review says so.
 */
export default function LocationNotice({ shopId, onOpen }: { shopId: string; onOpen: () => void }) {
  const t = useT();
  const [state, setState] = useState<{ status: string; note: string | null } | null>(null);
  const [later, setLater] = useState(false);
  useEffect(() => {
    let live = true;
    try { setLater(Number(localStorage.getItem(laterKey(shopId)) ?? 0) > Date.now()); } catch { /* storage unavailable */ }
    void sb().from('shops').select('location_status, location_note').eq('id', shopId).maybeSingle()
      .then(({ data }) => {
        const d = data as { location_status?: string; location_note?: string | null } | null;
        if (live && d?.location_status) setState({ status: d.location_status, note: d.location_note ?? null });
      });
    return () => { live = false; };
  }, [shopId]);
  if (!state || state.status === 'ok' || state.status === 'verified') return null;
  const hidden = HIDDEN.includes(state.status);
  if (state.status === 'review') return (
    <div className="note" role="note">
      <Icon name="pin" size={18} />
      <span>{t('مكان محلك مستني مراجعة فريق احلقلي عشان الـ pin برّه المحافظة اللي اخترتها. لحد ما يتأكد مش هيظهر للزباين في البحث.')}</span>
    </div>
  );
  if (later && !hidden) return null;
  const reason = state.note && !ISSUE_CODES.test(state.note) ? state.note : null;
  return (
    <div className={`note ${hidden ? 'err' : 'warn'}`} role="note">
      <Icon name="pin" size={18} />
      <span className="grid gap-2">
        <b>{t('محتاجين نأكد موقع محلك 📍')}</b>
        <span>{t('عشان الزباين اللي جنبك يلاقوك صح، حدّث عنوان محلك وحط الـ pin على باب المحل.')}</span>
        {reason && <span className="small">{t('ملاحظة فريق احلقلي:')} {reason}</span>}
        {hidden && <span className="small">{t('لحد ما تأكده، محلك مش ظاهر في بحث الزباين والحجز من التطبيق متوقف. الكاشير والحسابات والحجز من المحل شغالين عادي.')}</span>}
        <span className="row gap-2 wrap">
          <button type="button" className="btn sm" onClick={onOpen}>{t('تحديث عنوان وموقع المحل')}</button>
          {!hidden && <button type="button" className="btn sm ghost" onClick={() => {
            try { localStorage.setItem(laterKey(shopId), String(Date.now() + 86400000)); } catch { /* storage unavailable */ }
            setLater(true);
          }}>{t('لاحقًا')}</button>}
        </span>
      </span>
    </div>
  );
}
