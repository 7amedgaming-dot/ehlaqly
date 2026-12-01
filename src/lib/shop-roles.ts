/**
 * Shop roles (owner's master plan R26.1). The rules live in SQL (shop_role_perms, require_shop_perm); the desk
 * reads the caller's permissions from shop_my_access only to hide what the role can't open. Never trusted.
 */
export type ShopRole = 'owner' | 'admin' | 'manager' | 'cashier' | 'accountant' | 'barber';
export type ShopPerm = 'queue' | 'pos' | 'crm' | 'crm_merge' | 'shift' | 'shift_reopen' | 'reports' | 'money' | 'audit' | 'team' | 'settings' | 'search';
export type ShopAccess = { role: ShopRole | null; perms: ShopPerm[]; chair_id: string | null };

/** The roles the owner gives a team member (the owner is the shop's owner account). */
export const TEAM_ROLES = ['barber', 'manager', 'cashier', 'accountant'] as const;
export const ROLE_LABEL: Record<ShopRole, string> = {
  owner: 'صاحب المحل', admin: 'الإدارة', manager: 'مدير', cashier: 'كاشير', accountant: 'محاسب', barber: 'حلاق',
};

/** Desk sections that need a permission; any section not listed is open to the whole team. */
const SECTION_PERM: Record<string, ShopPerm> = {
  pos: 'pos', invoices: 'pos', queue: 'queue', accounts: 'shift', customers: 'crm', custom: 'settings',
};

/** null access = still loading or an older server: the server still refuses what the role may not do. */
export function roleAllows(access: ShopAccess | null, section: string): boolean {
  const need = SECTION_PERM[section];
  if (!need || !access) return true;
  return access.perms.includes(need);
}

export const can = (access: ShopAccess | null, perm: ShopPerm) => !!access?.perms.includes(perm);
