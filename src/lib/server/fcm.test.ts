import { generateKeyPairSync } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { fcmSend } from './fcm';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

// push_claim hands the rows out again after 50 seconds: a request that never ends would send the whole batch twice
it('no request to Google can wait forever', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', JSON.stringify({ project_id: 'fixture', client_email: 'a@fixture.test', private_key: privateKey }));
  const calls: RequestInit[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { calls.push(init); return Response.json({ access_token: 'fixture' }); }));
  expect(await fcmSend('device', { title: 't', body: 'b', url: '/', tag: 'n1', high: true })).toBe('ok');
  expect(calls).toHaveLength(2);
  for (const c of calls) expect(c.signal).toBeInstanceOf(AbortSignal);
});
