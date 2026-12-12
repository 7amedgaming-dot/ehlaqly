'use client';
import { useCallback, useEffect, useState } from 'react';
import { call } from './sb';
import type { TEAM_ROLES } from './shop-roles';

export type CustomRole = { id: string; name: string; perms: string[]; members: number };
export type TeamMember = {
  chair_id: string; barber: string; role: (typeof TEAM_ROLES)[number] | 'custom'; custom_role_id: string | null; commission_pct: number;
  status: string; linked: boolean; phone: string | null; in_since: string | null; today_min: number;
};
export type Team = { invite_code: string; members: TeamMember[]; custom_roles?: CustomRole[] };

/**
 * The shop's team (owner's «الفريق»): the list and every change to it. Each change reloads the list;
 * a failure lands in `err` (the database's message), the list stays as it was, and the change returns false.
 */
export function useShopTeam(shopId: string) {
  const [team, setTeam] = useState<Team | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<Team>('shop_team', { p_shop: shopId }).then(setTeam).catch((e) => setErr((e as Error).message)), [shopId]);
  useEffect(() => { void load(); }, [load]);
  /** Runs one change, then reloads; true when it went through. */
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setErr(null);
    try { await fn(); await load(); return true; } catch (e) { setErr((e as Error).message); return false; }
  }, [load]);
  return {
    team, err, load, run,
    clearErr: () => setErr(null),
    resetInvite: () => run(() => call('shop_invite_reset', { p_shop: shopId })),
    setRole: (m: TeamMember, role: (typeof TEAM_ROLES)[number]) => run(() => call('shop_team_set', { p_chair: m.chair_id, p_role: role, p_commission: m.commission_pct })),
    setCustomRole: (m: TeamMember, roleId: string) =>
      run(() => call('shop_team_set', { p_chair: m.chair_id, p_role: 'custom', p_commission: m.commission_pct, p_custom_role: roleId })),
    setCommission: (m: TeamMember, pct: number) =>
      run(() => call('shop_team_set', { p_chair: m.chair_id, p_role: m.role, p_commission: pct, p_custom_role: m.custom_role_id })),
    unlink: (m: TeamMember) => run(() => call('shop_team_unlink', { p_chair: m.chair_id })),
    add: (name: string) => run(() => call('shop_team_add', { p_shop: shopId, p_name: name })),
  };
}
