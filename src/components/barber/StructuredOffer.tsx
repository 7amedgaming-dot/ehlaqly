'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/components/PrefsProvider';
import { onlyDigits } from '@/lib/format';
import { call } from '@/lib/sb';
import { DAY_NAME, WEEK } from './HoursEditor';
import type { DeskInfo } from './ReceiptDesk';
import { cairoDay } from './pos-lib';

export type ServiceOffer = { service_key: string; price: number; days: number[]; ends_on: string };
const blank = { key: '', price: '', days: WEEK, end: '' };

export default function StructuredOffer({ shopId, info, onSave }: { shopId: string; info: DeskInfo | null; onSave: () => void }) {
  const t = useT();
  const [draft, setDraft] = useState(blank);
  const [hasOffer, setHasOffer] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let active = true;
    void call<ServiceOffer | null>('shop_service_offer_get', { p_shop: shopId, p_manage: true }).then((offer) => {
      if (!active) return;
      if (offer) { setDraft({ key: offer.service_key, price: String(offer.price), days: offer.days, end: offer.ends_on }); setHasOffer(true); }
      setReady(true);
    }).catch((e) => { if (active) setMsg({ ok: false, text: (e as Error).message }); });
    return () => { active = false; };
  }, [shopId]);

  const save = async (remove = false) => {
    setBusy(true); setMsg(null);
    try {
      await call('shop_service_offer_set', { p_shop: shopId, p_key: remove ? null : draft.key,
        p_price: remove ? null : Number(draft.price), p_days: remove ? null : draft.days, p_ends_on: remove ? null : draft.end });
      setHasOffer(!remove);
      if (remove) setDraft(blank);
      setMsg({ ok: true, text: t(remove ? 'العرض اتشال.' : 'العرض اتحفظ.') });
      onSave();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  return <details className="card">
    <summary className="desk-h">{t('عرض على خدمة')}</summary>
    <div className="grid gap-2 mt-2">
      {info?.offer && <p className="note"><span>{t('عرضك القديم')} · {info.offer}</span></p>}
      <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <label className="field">{t('الخدمة')}<select className="input" value={draft.key} required onChange={(e) => setDraft({ ...draft, key: e.target.value })}>
          <option value="">{t('اختار خدمة')}</option>
          {info?.services.filter((s) => s.offered).map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
        </select></label>
        <label className="price-row">{t('سعر العرض (جنيه)')}<input className="input num" dir="ltr" inputMode="numeric" required value={draft.price}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft({ ...draft, price: onlyDigits(e.target.value).slice(0, 4) })} /></label>
        <fieldset className="row flex-wrap"><legend>{t('أيام العرض')}</legend>
          {WEEK.map((day) => <label className="row small" key={day}>
            <input type="checkbox" checked={draft.days.includes(day)} onChange={(e) => setDraft({
              ...draft, days: e.target.checked ? [...draft.days, day] : draft.days.filter((d) => d !== day),
            })} />{t(DAY_NAME[day])}
          </label>)}
        </fieldset>
        <label className="field">{t('آخر يوم للعرض')}<input className="input" type="date" dir="ltr" min={cairoDay()} required value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} /></label>
        <span className="small muted">{t('السعر بيتطبق في أيام العرض وقت الحجز.')}</span>
        <div className="row">
          <button type="submit" className="btn sm" disabled={!ready || busy || !draft.days.length}>{t('احفظ العرض')}</button>
          {(hasOffer || info?.offer) && <button type="button" className="btn sm ghost" disabled={!ready || busy} onClick={() => void save(true)}>{t('شيل العرض')}</button>}
        </div>
      </form>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.text}</p>}
    </div>
  </details>;
}
