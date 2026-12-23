import { describe, expect, it } from 'vitest';
import { canPaintBeforeSession } from './session-boot';

describe('public first paint allowlist', () => {
  it.each(['/', '/login', '/about', '/app', '/barbers', '/explore', '/terms', '/privacy', '/s/shop', '/area/cairo'])('allows %s before restoring storage', (path) => {
    expect(canPaintBeforeSession(path)).toBe(true);
  });
  it.each([null, '/admin', '/admin/login', '/barber', '/delete-account', '/barbers/x', '/explore/x', '/account', '/bookings', '/r/id', '/login-extra', '/about/private', '/sibling/shop'])('keeps the gate for %s', (path) => {
    expect(canPaintBeforeSession(path)).toBe(false);
  });
});
