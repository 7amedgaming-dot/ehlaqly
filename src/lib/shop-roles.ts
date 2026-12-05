/**
 * Shop roles (owner's master plan R26.1). The rules live in SQL (shop_role_perms, require_shop_perm); the desk
 * reads the caller's permissions from shop_my_access only to hide what the role can't open. Never trusted.
 */
export type BuiltinShopRole = 'owner' | 'admin' | 'manager' | 'cashier' | 'accountant' | 'barber';
/** A custom role (R26.1) comes back from the server as `custom:<id>`; its name is shop_my_access.role_name. */
export type ShopRole = BuiltinShopRole | `custom:${string}`;
export type ShopPerm = 'queue' | 'pos' | 'crm' | 'crm_merge' | 'shift' | 'shift_reopen' | 'reports' | 'money' | 'audit' | 'team' | 'settings' | 'search';
export type ShopAccess = { role: ShopRole | null; role_name?: string | null; perms: ShopPerm[]; chair_id: string | null };

/** The roles the owner gives a team member (the owner is the shop's owner account). */
export const TEAM_ROLES = ['barber', 'manager', 'cashier', 'accountant'] as const;
export const ROLE_LABEL: Record<BuiltinShopRole, string> = {
  owner: 'صاحب المحل', admin: 'الإدارة', manager: 'مدير', cashier: 'كاشير', accountant: 'محاسب', barber: 'حلاق',
};

/** The permissions the owner may give a custom role (same list as shop_custom_permissions() in SQL). */
export const CUSTOM_PERMS = ['queue', 'pos', 'crm', 'shift', 'reports', 'money', 'audit', 'search'] as const satisfies readonly ShopPerm[];
export const PERM_LABEL: Record<(typeof CUSTOM_PERMS)[number], string> = {
  queue: 'الدور', pos: 'الكاشير', crm: 'الزباين', shift: 'الوردية والحسابات', reports: 'تقارير المحل كله',
  money: 'المصاريف والأرباح', audit: 'سجل العمليات', search: 'البحث',
};
/** A role's name on screen: built-in label, or «دور مخصص» for a custom one whose name isn't known here. */
export const roleLabel = (role: string) => ROLE_LABEL[role as BuiltinShopRole] ?? 'دور مخصص';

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
