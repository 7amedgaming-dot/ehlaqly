/** Admin 4.0 4.4أ: the database decides who may read; one failed read never fails the others; no key value leaves the server. */
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/admin/integrations/route';

const fetchMock = vi.fn();
const get = (token?: string) => GET(new NextRequest('http://localhost/', { headers: token ? { authorization: `Bearer ${token}` } : {} }));
const SHA = 'a'.repeat(40);

beforeEach(() => {
  vi.resetAllMocks(); vi.unstubAllEnvs();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://db.test'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'fixture-anon');
  vi.stubEnv('RAILWAY_GIT_COMMIT_SHA', SHA); vi.stubEnv('BEON_API_KEY', 'fixture-secret'); vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

it('refuses without a sign-in or the permission, before any GitHub read', async () => {
  expect((await get()).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
  fetchMock.mockResolvedValue(Response.json({ code: 'P0001', message: 'x' }, { status: 400 }));
  expect((await get('t')).status).toBe(403);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  fetchMock.mockRejectedValue(new Error('down'));
  expect((await get('t')).status).toBe(503);
});

it('reads each part apart and reports keys as there or not', async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url.startsWith('http://db.test')) return Response.json({ db_bytes: 1 });
    if (url.includes('uptime.yml')) return new Response('', { status: 403 });
    if (url.includes('/pulls')) return Response.json([{}, {}]);
    if (url.includes(`/compare/${SHA}...main`)) return Response.json({ ahead_by: 4 });
    return Response.json({ workflow_runs: [{ conclusion: 'success', updated_at: '2026-12-24T00:00:00Z', html_url: 'https://github.com/x' }] }, { headers: { date: 'Thu, 24 Dec 2026 10:00:00 GMT' } });
  });
  const r = await get('t'), text = await r.text(), body = JSON.parse(text);
  expect(body).toMatchObject({ db: { db_bytes: 1 }, site: { sha: SHA, behind: 4 }, keys: { beon: true, firebase: false },
    github: { uptime: null, open_prs: 2, backup: { ok: true, read_at: '2026-12-24T10:00:00.000Z' } } });
  expect(text).not.toContain('fixture-secret');
  // the person's token goes to the database only
  for (const [url, init] of fetchMock.mock.calls) if (!String(url).startsWith('http://db.test')) expect(JSON.stringify(init.headers)).not.toContain('Bearer');
});
