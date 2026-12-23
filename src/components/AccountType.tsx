'use client';
import { useEffect, useState } from 'react';
import { usePrefs } from '@/lib/prefs-context';
import { call, isAnonymous } from '@/lib/sb';
import { askConfirm } from '@/components/Dialogs';
import { HOME_OF } from '@/lib/auth';
import Icon from '@/components/Icon';

/** «نوع الحساب»: a customer becomes a barber and back (set_my_account_type; a shop owner or worker stays a barber). */
export default function AccountType({ role }: { role: 'customer' | 'barber' }) {
  const { t } = usePrefs();
  const [anon, setAnon] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { void isAnonymous().then(setAnon).catch(() => setAnon(true)); }, []);
  if (anon !== false) return null;   // «دخول سريع» has no account to change
  const to = role === 'customer' ? 'barber' : 'customer';
  const change = async () => {
    const ok = await askConfirm(t(to === 'barber' ? 'تحوّل حسابك لحساب حلاق؟ هتقدر تسجّل محلك وتدير شغلك.' : 'تحوّل حسابك لحساب زبون؟ هتحجز عند الحلاقين بدل ما تدير محل.'),
      { title: t('غيّر نوع الحساب'), ok: t('غيّر'), cancel: t('إلغاء') });
    if (!ok) return;
    setBusy(true); setErr('');
    try { await call('set_my_account_type', { p_role: to }); window.location.assign(HOME_OF[to]); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <section id="s-account" className="grid gap-2" aria-labelledby="s-kind">
      <h2 id="s-kind" className="set-h">{t('نوع الحساب')}</h2>
      <div className="set-group">
        <div className="set-row"><div><b>{t(role === 'customer' ? 'حساب عادي (زبون)' : 'حساب حلاق')}</b>
          <span className="muted">{t(to === 'barber' ? 'عندك محل؟ حوّل حسابك لحساب حلاق.' : 'مش بتدير محل؟ حوّل حسابك لحساب زبون.')}</span></div>
          <button type="button" className="btn sm ghost" style={{ width: 'auto' }} disabled={busy} onClick={() => void change()}>
            <Icon name={to === 'barber' ? 'scissors' : 'user'} size={18} />{t(to === 'barber' ? 'خليه حساب حلاق' : 'خليه حساب زبون')}</button></div>
        {err && <p className="err-box" role="alert">{t(err)}</p>}
      </div>
    </section>
  );
}

