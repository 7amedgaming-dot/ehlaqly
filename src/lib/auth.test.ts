import { describe, expect, it } from 'vitest';
import { canOpen, safeInternalPath } from './auth';

describe('canOpen (screen gate)', () => {
  it('guests see customer screens only', () => {
    expect(canOpen(null, false, 'customer')).toBe(true);
    expect(canOpen(null, false, 'barber')).toBe(false);
    expect(canOpen(null, false, 'admin')).toBe(false);
  });
  it('customers and barbers stay in their own system', () => {
    expect(canOpen('customer', true, 'customer')).toBe(true);
    expect(canOpen('customer', true, 'barber')).toBe(false);
    expect(canOpen('customer', true, 'admin')).toBe(false);
    expect(canOpen('barber', true, 'barber')).toBe(true);
    expect(canOpen('barber', true, 'customer')).toBe(false);
    expect(canOpen('barber', true, 'admin')).toBe(false);
  });
  it("the owner's admin account opens all three", () => {
    expect(canOpen('admin', true, 'admin')).toBe(true);
    expect(canOpen('admin', true, 'barber')).toBe(true);
    expect(canOpen('admin', true, 'customer')).toBe(true);
  });
  it('a role without a session opens nothing private', () => {
    expect(canOpen('admin', false, 'admin')).toBe(false);
    expect(canOpen('barber', false, 'barber')).toBe(false);
  });
});


describe('safeInternalPath', () => {
  it('preserves a local page, query and fragment', () => {
    expect(safeInternalPath('/s/shop?area=Dokki#book')).toBe('/s/shop?area=Dokki#book');
    expect(safeInternalPath('/')).toBe('/');
  });
  it('rejects external URLs and invalid paths', () => {
    expect(safeInternalPath('https://example.org/')).toBeNull();
    expect(safeInternalPath('explore')).toBeNull();
    expect(safeInternalPath(null)).toBeNull();
  });
});
