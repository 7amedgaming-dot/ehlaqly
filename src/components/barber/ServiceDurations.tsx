'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { onlyDigits } from '@/lib/format';
import { call } from '@/lib/sb';

type Service = { key: string; name: string; duration_min: number; custom: boolean };

export default function ServiceDurations({ shopId }: { shopId: string }) {
  const t = useT();
  const [services, setServices] = useState<Service[]>([]);
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void call<Service[]>('shop_service_list', { p_shop: shopId }).then((rows) => {
      if (active) setServices(rows.filter((row) => !row.custom));
    }).catch((e) => { if (active) setMsg({ ok: false, text: (e as Error).message }); });
    return () => { active = false; };
  }, [shopId]);
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const values = Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, value === '' ? null : Number(value)]));
      await call('shop_service_duration_set', { p_shop: shopId, p_durations: values });
      const rows = await call<Service[]>('shop_service_list', { p_shop: shopId });
      setServices(rows.filter((row) => !row.custom));
      setChanges({});
      setMsg({ ok: true, text: t('اتحفظت مدد الخدمات.') });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return <details className="card">
    <summary className="desk-h"><Icon name="clock" size={20} />{t('مدة الخدمات الأساسية')}</summary>
    <div className="grid gap-2 mt-2">
      <span className="muted small">{t('المدة بالدقايق للحجوزات الجديدة. سيبها فاضية عشان ترجع للمدة المعتادة.')}</span>
      {services.map((s) => <label className="price-row" key={s.key}>
        <span>{s.name}</span>
        <input className="input num" dir="ltr" inputMode="numeric" disabled={busy} value={changes[s.key] ?? String(s.duration_min)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const value = onlyDigits(e.target.value).slice(0, 3);
            setChanges((current) => ({ ...current, [s.key]: value }));
          }} />
      </label>)}
      <button type="button" className="btn sm" disabled={busy || !Object.keys(changes).length} onClick={save}>{t('احفظ المدد')}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.text}</p>}
    </div>
  </details>;
}
