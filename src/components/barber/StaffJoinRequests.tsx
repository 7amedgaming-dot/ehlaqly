'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';

type Request = { id: string; name: string };
type Chair = { chair_id: string; barber: string };

export default function StaffJoinRequests({ shop, unlinked, onChange }: {
  shop: string; unlinked: Chair[]; onChange: () => Promise<unknown>;
}) {
  const t = useT();
  const [pending, setPending] = useState<Request[]>([]);
  const [target, setTarget] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setPending(await call<Request[]>('shop_join_pending', { p_shop: shop }));
  }, [shop]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void load().catch(() => {}); };
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [load]);

  const decide = async (id: string, accept: boolean) => {
    setErr(null); setBusy(id);
    try {
      await call('shop_join_decide', { p_shop: shop, p_request: id, p_accept: accept, p_chair: accept ? target[id] || null : null });
      await Promise.all([load(), onChange()]);
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  };

  if (!pending.length && !err) return null;
  return (
    <div className="grid gap-2">
      <h3 className="h3">{t('طلبات الانضمام')}</h3>
      {pending.map((r) => (
        <div className="team-row" key={r.id}>
          <b>{t(r.name)}</b>
          {unlinked.length > 0 && <label className="field small">{t('ضيفه أو اربطه بحلاق موجود')}
            <select className="input" value={target[r.id] ?? ''} disabled={busy !== null} onChange={(e) => setTarget({ ...target, [r.id]: e.target.value })}>
              <option value="">{t('ضيف حلاق جديد')}</option>
              {unlinked.map((c) => <option key={c.chair_id} value={c.chair_id}>{c.barber}</option>)}
            </select>
          </label>}
          <div className="actions two">
            <button type="button" className="btn sm" disabled={busy !== null} onClick={() => void decide(r.id, true)}>{t('اقبل الانضمام')}</button>
            <button type="button" className="btn sm ghost danger" disabled={busy !== null} onClick={() => void decide(r.id, false)}>{t('ارفض الانضمام')}</button>
          </div>
        </div>
      ))}
      {err && <p className="err" role="alert">{t(err)}</p>}
    </div>
  );
}
