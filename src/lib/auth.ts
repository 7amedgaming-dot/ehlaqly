import type { UserRole } from './types';

/** Where each system lives. A signed-in user is always sent to their own. */
export const HOME_OF = { customer: '/', barber: '/barber', admin: '/admin' } as const;

export type Area = 'admin' | 'barber' | 'customer';

/**
 * May this person open this system's screens? The owner's admin account opens all three
 * (admin, barber, customer). This is only the screen check: the database rules decide what
 * data anyone sees, so an admin's barber screens show only shops they own or work at.
 */
export function canOpen(role: UserRole | null, loggedIn: boolean, area: Area): boolean {
  if (area === 'customer') return !loggedIn || role === 'customer' || role === 'admin';
  if (!loggedIn || !role) return false;
  return role === area || role === 'admin';
}

/** Which screen "/" shows an admin: the admin panel, unless they switched to the customer view. */
export const VIEW_KEY = 'ehlaqly:view';
export function readView(): Area | null {
  try { const v = sessionStorage.getItem(VIEW_KEY); return v === 'admin' || v === 'barber' || v === 'customer' ? v : null; } catch { return null; }
}
export function setView(v: Area) { try { sessionStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } }


/** Keep post-auth navigation on the current site's routes and preserve query and hash. */
export function safeInternalPath(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(value)) return null;
  try {
    const origin = 'https://ehlaqly.invalid';
    const target = new URL(value, origin);
    if (target.origin !== origin || target.pathname.startsWith('//')) return null;
    return target.pathname + target.search + target.hash;
  } catch {
    return null;
  }
}
