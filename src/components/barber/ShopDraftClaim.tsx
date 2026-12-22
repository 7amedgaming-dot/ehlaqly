'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { askConfirm } from '@/components/Dialogs';
import { useT } from '@/lib/prefs-context';
import { call, callOr } from '@/lib/sb';

/* A3.5: a shop the Ehlaqly team added in this barber's name waits for him. It shows only when his phone is verified
   and matches; «ده محلي» makes the real shop on his account (claim_shop_draft checks everything in the database). */
type Waiting = { id: string; shop_name: string; area: string; owner_name: string };

/** /barber#invite=…: tells the owner which shop waits and which number to sign in with. The link itself opens nothing. */
export function ShopInvite() {
  const t = useT();
  const [invite, setInvite] = useState<{ state: 'open' | 'ended'; shop_name?: string; phone_end?: string } | null>(null);
  useEffect(() => {
    const token = /^#invite=([0-9a-f]{32})$/.exec(location.hash)?.[1];
    if (!token) return;
    let live = true;
    void call<NonNullable<typeof invite>>('shop_invite_open', { p_token: token }).then((x) => { if (live) setInvite(x); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!invite) return null;
  return <p className="note" role="status"><Icon name="store" size={20} /><span>{invite.state === 'open'
    ? t('«{shop}» مستنيك. ادخل أو اعمل حساب بالرقم اللي آخره {end} وأكده، وهتلاقي محلك جاهز تستلمه.', { shop: invite.shop_name ?? '', end: invite.phone_end ?? '' })
    : t('الدعوة دي خلصت أو اتستخدمت. لو محلك لسه مستنيك، هيظهرلك أول ما تدخل برقمك.')}</span></p>;
}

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
  const decline = async (d: Waiting) => {
    if (busy || !await askConfirm(t('متأكد إن «{shop}» مش محلك؟ هنمسحه من على رقمك.', { shop: d.shop_name }), { title: t('مش محلي'), ok: t('أيوه، مش محلي'), cancel: t('رجوع'), danger: true })) return;
    setBusy(d.id); setErr('');
    try { await call('decline_shop_draft', { p_draft: d.id }); setList((x) => x.filter((y) => y.id !== d.id)); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(null); }
  };
  return (
    <section className="card grid gap-2" aria-label={t('محل مستنيك')}>
      <h2 className="h3 row"><Icon name="store" size={22} />{t('محل مستنيك')}</h2>
      <p className="small muted">{t('فريق احلقلي سجّل المحل ده باسمك ورقمك. لو ده محلك، اربطه بحسابك.')}</p>
      {list.map((d) => (
        <div key={d.id} className="between wrap" data-draft={d.id}>
          <span><b>{d.shop_name}</b>{d.area ? <span className="small muted"> · {d.area}</span> : null}</span>
          <span className="row gap-2">
            <button type="button" className="btn sm" disabled={!!busy} aria-busy={busy === d.id} onClick={() => void claim(d)}>
              {busy === d.id ? t('لحظة...') : t('ده محلي')}</button>
            <button type="button" className="btn sm ghost" disabled={!!busy} onClick={() => void decline(d)}>{t('مش محلي')}</button></span>
        </div>
      ))}
      {err && <p className="err" role="alert">{t(err)}</p>}
    </section>
  );
}
