'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { call, callOr } from '@/lib/sb';

/* A3.5: a shop the Ehlaqly team added in this barber's name waits for him. It shows only when his phone is verified
   and matches; «ده محلي» makes the real shop on his account (claim_shop_draft checks everything in the database). */
type Waiting = { id: string; shop_name: string; area: string; owner_name: string };

export default function ShopDraftClaim({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [list, setList] = useState<Waiting[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    void callOr<Waiting[]>('my_shop_drafts', {}, async () => []).then((x) => { if (live) setList(Array.isArray(x) ? x : []); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!list.length) return null;
  const claim = async (d: Waiting) => {
    if (busy) return;
    setBusy(d.id); setErr('');
    try { await call('claim_shop_draft', { p_draft: d.id }); setList((x) => x.filter((y) => y.id !== d.id)); setBusy(null); onDone(); }
    catch (x) { setErr((x as Error).message); setBusy(null); }
  };
  return (
    <section className="card grid gap-2" aria-label={t('محل مستنيك')}>
      <h2 className="h3 row"><Icon name="store" size={22} />{t('محل مستنيك')}</h2>
      <p className="small muted">{t('فريق احلقلي سجّل المحل ده باسمك ورقمك. لو ده محلك، اربطه بحسابك.')}</p>
      {list.map((d) => (
        <div key={d.id} className="between wrap" data-draft={d.id}>
          <span><b>{d.shop_name}</b>{d.area ? <span className="small muted"> · {d.area}</span> : null}</span>
          <button type="button" className="btn sm" disabled={!!busy} aria-busy={busy === d.id} onClick={() => void claim(d)}>
            {busy === d.id ? t('لحظة...') : t('ده محلي')}</button>
        </div>
      ))}
      {err && <p className="err" role="alert">{t(err)}</p>}
    </section>
  );
}
