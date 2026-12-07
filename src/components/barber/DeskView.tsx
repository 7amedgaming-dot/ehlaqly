'use client';
import { createContext, useContext } from 'react';
import { term, type Term, type View } from '@/lib/desk-view';

/** The desk's view for everything under it; outside a desk (or in tests) the full words. */
export const DeskViewCtx = createContext<View>('full');

export function useDeskView() {
  const view = useContext(DeskViewCtx);
  return { view, term: (k: Term) => term(view, k) };
}
