'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePrefs } from '@/components/PrefsProvider';
import { fmtNum } from '@/lib/i18n';
import { onlyDigits } from '@/lib/format';
import { call } from '@/lib/sb';

export type ShopPackage = { key: string; name: string; price: number; active: boolean; components: string[]; names: string[]; saving: number };
type Service = { key: string; name: string; chair_id: string | null; offered: boolean };
type Draft = { key: string | null; name: string; price: string; components: string[] };
const empty: Draft = { key: null, name: '', price: '', components: [] };

export default function ServicePackages({ shopId, onSave }: { shopId: string; onSave: () => void }) {
  const { t, prefs: { lang } } = usePrefs();
  const [packages, setPackages] = useState<ShopPackage[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [draft, setDraft] = useState<Draft>(empty);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [list, all] = await Promise.all([
      call<ShopPackage[]>('shop_packages_list', { p_shop: shopId, p_manage: true }),
      call<Service[]>('shop_service_list', { p_shop: shopId }),
    ]);
    setPackages(list);
    setServices(all.filter((s) => s.offered && !s.chair_id && !list.some((p) => p.key === s.key)));
  }, [shopId]);

  useEffect(() => { void load().catch((e) => setError((e as Error).message)); }, [load]);

  const save = async (hide?: string) => {
    setBusy(true); setError(null);
    try {
      if (hide) await call('shop_package_hide', { p_shop: shopId, p_key: hide });
      else await call('shop_package_save', { p_shop: shopId, p_key: draft.key, p_name: draft.name,
        p_price: Number(draft.price), p_components: draft.components, p_active: true });
      setDraft(empty);
      onSave();
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return <details className="card">
    <summary className="desk-h">{t('باقات الخدمات')}</summary>
    <div className="grid gap-2 mt-2">
      {packages.map((p) => <div className="between card" key={p.key}>
        <span><b>{p.name}</b><br />{p.names.join(' + ')} · {t('{price} جنيه', { price: fmtNum(p.price, lang) })}
          {!!p.saving && <span className="muted"> · {t('وفّرت {price} جنيه', { price: fmtNum(p.saving, lang) })}</span>}
          {!p.active && <span className="muted"> · {t('موقوفة')}</span>}
        </span>
        <div className="row flex-wrap">
          <button type="button" className="btn sm ghost" disabled={busy} onClick={() => setDraft({ key: p.key, name: p.name, price: String(p.price), components: p.components })}>{t('عدّل')}</button>
          {p.active && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void save(p.key)}>{t('وقّف الباقة')}</button>}
        </div>
      </div>)}
      <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="field">{t('اسم الباقة')}<input className="input" maxLength={40} required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
        <label className="price-row">{t('سعر الباقة (جنيه)')}<input className="input num" dir="ltr" inputMode="numeric" required value={draft.price}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft({ ...draft, price: onlyDigits(e.target.value).slice(0, 4) })} /></label>
        <fieldset className="grid gap-1"><legend>{t('الخدمات اللي في الباقة')}</legend>
          {services.map((s) => <label className="row small" key={s.key}>
            <input type="checkbox" checked={draft.components.includes(s.key)} onChange={(e) => setDraft({
              ...draft, components: e.target.checked ? [...draft.components, s.key] : draft.components.filter((key) => key !== s.key),
            })} />{s.name}
          </label>)}
        </fieldset>
        <div className="row">
          <button type="submit" className="btn sm" disabled={busy || !draft.price || draft.components.length < 2}>{t('احفظ الباقة')}</button>
          {draft.key && <button type="button" className="btn sm ghost" onClick={() => setDraft(empty)}>{t('إلغاء')}</button>}
        </div>
      </form>
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  </details>;
}
