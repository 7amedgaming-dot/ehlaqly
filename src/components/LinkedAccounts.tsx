'use client';
import { useIosApp } from '@/lib/useNative';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { FacebookMark, GoogleMark } from '@/components/SocialMarks';
import { canUnlink, hasSession, linkSocial, myMethods, linkedSocial, socialProviders, unlinkSocial, type Social } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';

// Arabic names; t() gives Google / Facebook / Apple in English mode
const NAME: Record<string, string> = { google: 'جوجل', facebook: 'فيسبوك', apple: 'آبل' };

/**
 * «الحسابات المربوطة» in account settings: link Google / Facebook to this account, or unlink one —
 * only while another way in stays (phone + password, or another linked account).
 */
export default function LinkedAccounts() {
  const t = useT();
  const ios = useIosApp();
  const [ready, setReady] = useState(false);
  const [on, setOn] = useState<Record<Social, boolean> | null>(null);
  const [linked, setLinked] = useState<{ provider: Social; email: string | null }[]>([]);
  const [methods, setMethods] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  const load = async () => {
    if (!(await hasSession().catch(() => false))) return;
    const [p, l, m] = await Promise.all([socialProviders(), linkedSocial().catch(() => []), myMethods().catch(() => [])]);
    setOn(p); setLinked(l); setMethods(m); setReady(true);
  };
  useEffect(() => { void load(); }, []);
  if (ios !== false || !ready || !on) return null;

  const link = async (p: Social) => {
    setMsg(null); setBusy(p);
    try { await linkSocial(p, location.pathname); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); setBusy(null); }
  };
  const unlink = async (p: Social) => {
    setMsg(null); setBusy(p);
    try { await unlinkSocial(p); await load(); setMsg({ ok: true, t: t('اتفك ربط {name}.', { name: t(NAME[p]) }) }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    setBusy(null);
  };

  const shown = (['google', 'facebook'] as Social[]).filter((p) => on[p] || linked.some((l) => l.provider === p));
  if (!shown.length) return null;
  return (
    <section className="card grid gap-2">
      <b className="row"><Icon name="shield" size={18} />{t('الحسابات المربوطة')}</b>
      <span className="muted small">{t('اربط جوجل أو فيسبوك عشان تدخل أسرع. إيميل جوجل الموثّق بيوصلك عليه كود لو نسيت كلمة السر.')}</span>
      {shown.map((p) => {
        const l = linked.find((x) => x.provider === p);
        const mustKeep = !!l && !canUnlink(methods, p);
        return (
          <div key={p} className="between">
            <span className="row">{p === 'google' ? <GoogleMark size={20} /> : <FacebookMark size={20} />}
              <span>{t(NAME[p])}{l?.email ? <span className="muted small" dir="ltr"> · {l.email}</span> : null}</span></span>
            {l
              ? <button type="button" className="btn sm ghost" disabled={busy !== null || mustKeep} title={mustKeep ? t('دي الطريقة الوحيدة اللي بتدخل بيها') : undefined}
                  onClick={() => void unlink(p)}>{busy === p ? t('لحظة...') : t('فك الربط')}</button>
              : <button type="button" className="btn sm" disabled={busy !== null || !on[p]} onClick={() => void link(p)}>{busy === p ? t('لحظة...') : t('اربط')}</button>}
          </div>
        );
      })}
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.t}</p>}
    </section>
  );
}
