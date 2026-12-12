'use client';
import { useCallback, useEffect, useState } from 'react';
import { call } from './sb';
import { loadFailed } from '@/components/ui';

export type Expense = { id: string; day: string; category: string; amount: number; note: string };
export type ExpenseInput = { category: string; amount: number; note: string };

/**
 * The shop's expenses between two days («محل بسيط» and the accounts screen): the list, and adding,
 * changing and deleting one. Every change reloads the list and calls `onChange` (the totals above it).
 */
export function useShopExpenses(shopId: string, from: string, to: string, onChange: () => void) {
  const [list, setList] = useState<Expense[]>([]);
  const load = useCallback(() => call<Expense[]>('shop_expenses_list', { p_shop: shopId, p_from: from, p_to: to })
    .then(setList).catch(loadFailed(() => { void load(); })), [shopId, from, to]);
  useEffect(() => { void load(); }, [load]);
  const after = async () => { await load(); onChange(); };
  return {
    list, load,
    /** Adds one, or changes `id` when given. Throws the database's error. */
    save: async (e: ExpenseInput, id?: string | null) => {
      if (id) await call('shop_expense_update', { p_expense: id, p_category: e.category, p_amount: e.amount, p_note: e.note });
      else await call('shop_expense_add', { p_shop: shopId, p_category: e.category, p_amount: e.amount, p_note: e.note });
      await after();
    },
    /** Deletes one. Throws the database's error. */
    remove: async (id: string) => { await call('shop_expense_delete', { p_expense: id }); await after(); },
  };
}
