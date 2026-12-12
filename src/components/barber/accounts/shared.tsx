'use client';
import { useT } from '@/lib/prefs-context';
import { createContext, useContext } from 'react';
import { type Account, type Overview } from '../acc-lib';

export function AccountPick({ accounts, value, onChange, label = 'من حساب' }: { accounts: Account[]; value: string; onChange: (v: string) => void; label?: string }) {
  const t = useT();
  return (
    <label className="field"><span className="small muted">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{t(a.name)}</option>)}
      </select></label>
  );
}

export const cashId = (o: Overview) => o.accounts.find((a) => a.kind === 'cash' && a.active)?.id ?? o.accounts[0]?.id ?? '';

// the shop id for nested pieces
export const ShopCtx = createContext('');

export const useShopId = () => useContext(ShopCtx);
