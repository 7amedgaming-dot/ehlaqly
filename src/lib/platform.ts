import { sb, whoami } from '@/lib/sb';

/**
 * The signed-in platform account (platform_me in 20261212000221_platform_roles_mfa_audit.sql): its role,
 * what it may do, and the 2FA state of this session. The database checks every admin function again;
 * this only decides which sections the admin screen shows.
 */
export type BuiltinPlatformRole = 'super_admin' | 'admin' | 'support' | 'accountant' | 'marketing';
export type PlatformRole = BuiltinPlatformRole | `custom:${string}`;
export type PlatformPerm = 'stats' | 'shops.read' | 'shops.edit' | 'accounts.read' | 'accounts.delete' | 'moderation' | 'payments'
  | 'books' | 'coupons' | 'listings' | 'plans.read' | 'plans.edit' | 'audit.read' | 'platform' | 'support.tickets' | 'bookings.read' | 'shops.assist';
export type PlatformMe = {
  role: PlatformRole; role_label?: string | null; perms: PlatformPerm[]; aal: 'aal1' | 'aal2'; mfa_enrolled: boolean; mfa_required: boolean;
  aal_ok: boolean; recent_mfa: boolean;
};

export const ROLE_LABEL: Record<BuiltinPlatformRole, string> = {
  super_admin: 'مدير عام', admin: 'إدارة', support: 'دعم فني', accountant: 'محاسب', marketing: 'تسويق',
};

const ALL: PlatformPerm[] = ['stats', 'shops.read', 'shops.edit', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'platform', 'shops.assist'];

/**
 * platform_me(); before its migration is applied (Railway deploys the screen first), an admin by the old
 * rule sees the old full panel. Nothing is opened by this: every admin function still checks in the database.
 */
export async function platformMe(): Promise<PlatformMe | null> {
  const { data, error } = await sb().rpc('platform_me');
  if (!error) return data as PlatformMe | null;
  if (error.code !== 'PGRST202' && error.code !== '42883') return null;
  const w = await whoami().catch(() => null);
  return w?.is_admin ? { role: 'super_admin', perms: ALL, aal: 'aal1', mfa_enrolled: false, mfa_required: false, aal_ok: true, recent_mfa: true } : null;
}

export const can = (me: PlatformMe | null, perm: PlatformPerm) => !!me?.perms.includes(perm);
