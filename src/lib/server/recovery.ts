import { after } from 'next/server';
import { devEcho } from './otp';

/** Return before the account lookup or delivery in production. The requester sees neither outcome. */
export async function recoveryStarted(body: Record<string, unknown>, deliver: () => Promise<{ devCode?: string } | null>) {
  const send = async () => {
    try { return await deliver(); }
    catch { console.error('Password recovery delivery failed'); return null; }
  };
  const respond = (devCode?: string) => Response.json(
    { ...body, ...(devCode ? { devCode } : {}) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
  if (devEcho()) return respond((await send())?.devCode);
  after(async () => { await send(); });
  return respond();
}
