import { describe, expect, it } from 'vitest';
import { can, roleAllows, type ShopAccess } from './shop-roles';

const barber: ShopAccess = { role: 'barber', perms: ['queue', 'pos', 'search'], chair_id: 'c' };
const accountant: ShopAccess = { role: 'accountant', perms: ['shift', 'reports', 'money', 'audit', 'search'], chair_id: 'c' };

describe('desk sections per shop role', () => {
  it('hides what the role may not open and keeps the rest', () => {
    expect(roleAllows(barber, 'customers')).toBe(false);
    expect(roleAllows(barber, 'accounts')).toBe(false);
    expect(roleAllows(barber, 'pos')).toBe(true);
    expect(roleAllows(barber, 'services')).toBe(true);
    expect(roleAllows(accountant, 'pos')).toBe(false);
    expect(roleAllows(accountant, 'accounts')).toBe(true);
  });
  it('shows everything while the access is loading (the server still checks)', () => {
    expect(roleAllows(null, 'customers')).toBe(true);
    expect(can(null, 'audit')).toBe(false);
    expect(can(accountant, 'audit')).toBe(true);
  });
});
