import { afterEach, describe, expect, it } from 'vitest';
import { POST, GET } from './route';

const saved = process.env.CRON_SECRET;
afterEach(() => { process.env.CRON_SECRET = saved; });

describe('/api/push/flush needs the cron secret (refactor PR 4)', () => {
  it('refuses a call without the header, with a wrong one, and when no secret is configured', async () => {
    process.env.CRON_SECRET = 'test-secret';
    expect((await POST(new Request('http://localhost/api/push/flush', { method: 'POST' }))).status).toBe(401);
    expect((await POST(new Request('http://localhost/api/push/flush', { method: 'POST', headers: { 'x-cron-secret': 'nope' } }))).status).toBe(401);
    expect((await GET(new Request('http://localhost/api/push/flush'))).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await POST(new Request('http://localhost/api/push/flush', { method: 'POST', headers: { 'x-cron-secret': '' } }))).status).toBe(401);
  });
});
