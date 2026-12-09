'use client';

import { useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { latinDigits } from '@/lib/format';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';
import AdminAccountDetail from '@/components/AdminAccountDetail';

type Customer = { id: string; name: string; phone_last4: string | null; phone_verified: boolean; created_at: string };

export default function AdminCustomers({ canSuspend = false }: { canSuspend?: boolean }) {
  const t = useT();
  const [value, setValue] = useState('');
  const [results, setResults] = useState<Customer[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const search = async () => {
    setBusy(true);
    setResults(null);
    setError('');
    try { setResults(await call<Customer[]>('admin_customers', { p_query: latinDigits(value).trim() })); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="users" size={22} />{t('كل الزباين')}</h2>
      <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); if (!busy && value.trim().length >= 3) void search(); }}>
        <label className="field"><span>{t('اسم الزبون أو رقم موبايله أو معرّف حسابه')}</span>
          <input className="input" value={value} maxLength={80} disabled={busy} onChange={(event) => setValue(event.target.value)} />
        </label>
        <button type="submit" className="btn sm ghost" disabled={busy || value.trim().length < 3}>{t('دوّر')}</button>
      </form>
      {busy && <p className="muted small" role="status">{t('بنحمّل...')}</p>}
      {error && <p className="err" role="alert">{t(error)}</p>}
      {results?.length === 0 && <p className="muted">{t('مفيش زباين مطابقين.')}</p>}
      {results?.map((customer) => (
        <article className="admin-shop" key={customer.id}>
          <div className="between"><b>{customer.name || t('زبون')}</b>
            <span className="small muted">{new Date(customer.created_at).toLocaleDateString(uiLocale(), { timeZone: 'Africa/Cairo' })}</span>
          </div>
          {customer.phone_last4 && <span className="small muted">
            <span dir="ltr">•••• {customer.phone_last4}</span>{customer.phone_verified && <span> · {t('رقم مؤكّد')}</span>}
          </span>}
          <span className="small muted" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{customer.id}</span>
          <button type="button" className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setOpen(customer.id)}>{t('التفاصيل')}</button>
        </article>
      ))}
      {open && <AdminAccountDetail id={open} canSuspend={canSuspend} onClose={() => setOpen(null)} />}
    </section>
  );
}
