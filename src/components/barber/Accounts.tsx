'use client';
import { useDeskView } from './DeskView';
import { useT } from '@/lib/prefs-context';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { type Overview } from './acc-lib';
import { ShopCtx } from './accounts/shared';
import { Today } from './accounts/today';
import { Money, Expenses } from './accounts/money';
import { Staff } from './accounts/staff';
import { Suppliers } from './accounts/suppliers';
import { AccSettingsBox } from './accounts/reports';
export { AccReportCards } from './accounts/reports';

export type AccountSection = 'today' | 'money' | 'expenses' | 'staff' | 'suppliers' | 'settings';

type Sub = AccountSection;

const SUBS: { k: Sub; label: string; icon: string; owner: boolean }[] = [
  { k: 'today', label: 'اليوم', icon: 'clock', owner: false },
  { k: 'money', label: 'الخزنة', icon: 'wallet', owner: true },
  { k: 'expenses', label: 'المصاريف', icon: 'receipt', owner: true },
  { k: 'staff', label: 'الحلاقين', icon: 'users', owner: true },
  { k: 'suppliers', label: 'الموردين', icon: 'store', owner: true },
  { k: 'settings', label: 'الإعدادات', icon: 'gear', owner: true },
];

/**
 * الحسابات (included with the plan): today and the shift, money accounts and transfers, expenses, staff pay,
 * suppliers and the settings. Its reports (profit and loss, accounts, best customers) live in the one «التقارير» screen. Zero setup: the accounts and categories exist already.
 * A barber sees «اليوم» only (open / close the shift); the rest is the owner's.
 */
export default function Accounts({ shopId, start = 'today' }: { shopId: string; start?: Sub }) {
  return <ShopCtx.Provider value={shopId}><AccountsInner shopId={shopId} start={start} /></ShopCtx.Provider>;
}

function AccountsInner({ shopId, start }: { shopId: string; start: Sub }) {
  const t = useT();
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sub, setSub] = useState<Sub>(start);   // «مصروف جديد» on the home opens on «المصاريف»
  const load = useCallback(() => call<Overview>('acc_overview', { p_shop: shopId }).then((x) => { setO(x); setErr(null); }).catch((e) => setErr((e as Error).message)), [shopId]);
  useEffect(() => { void load(); }, [load]);
  const { term } = useDeskView();   // before the early returns: hooks run in the same order every render
  if (err && !o) return <p className="note warn"><Icon name="alert" size={18} /><span>{err}</span></p>;
  if (!o) return <div className="empty">{t('بنفتح الحسابات...')}</div>;
  const d = o.settings.decimals;
  const subs = SUBS.filter((s) => o.owner || !s.owner);
  return (
    <div className="grid gap-3">
      <h2 className="desk-h"><Icon name="wallet" size={22} />{t('الحسابات')}</h2>
      {subs.length > 1 && (
        <div className="tool-tabs" role="tablist">
          {subs.map((s) => <button key={s.k} role="tab" aria-selected={sub === s.k} className={`tool-tab${sub === s.k ? ' on' : ''}`} onClick={() => setSub(s.k)}><Icon name={s.icon} size={18} />{t(s.k === 'money' ? term('money') : s.label)}</button>)}
        </div>
      )}
      {err && <p className="err">{err}</p>}
      {sub === 'today' && <Today shopId={shopId} o={o} d={d} onChange={load} />}
      {sub === 'money' && o.owner && <Money shopId={shopId} o={o} d={d} onChange={load} />}
      {sub === 'expenses' && o.owner && <Expenses shopId={shopId} o={o} d={d} onChange={load} />}
      {sub === 'staff' && o.owner && <Staff shopId={shopId} o={o} d={d} />}
      {sub === 'suppliers' && o.owner && <Suppliers shopId={shopId} o={o} d={d} onChange={load} />}
      {sub === 'settings' && o.owner && <AccSettingsBox shopId={shopId} o={o} onChange={load} />}
    </div>
  );
}
