import { describe, expect, it } from 'vitest';
import { GET } from './route';

describe('GET /api/otp/send', () => {
  it('tells the sign-in page which checks are on, but not which secrets are set (admins only)', async () => {
    const j = await (await GET(new Request('http://localhost/api/otp/send'))).json();
    expect(j).toHaveProperty('otp');
    expect(j).toHaveProperty('email');
    expect(j).not.toHaveProperty('setup');
  });
});
