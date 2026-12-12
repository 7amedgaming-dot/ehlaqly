import type { SignInWays } from './sb';

type SessionMirror = { user: { is_anonymous?: boolean } };
type StartResult<T> = { signedIn: false } | { signedIn: true; shops: T[]; gmail: boolean; phoneOk: boolean };

type StartupDeps<T> = {
  readSession: () => Promise<SessionMirror | null>;
  readShops: () => Promise<T[]>;
  readGmail: () => Promise<boolean>;
  readWays: () => Promise<SignInWays>;
};

/** Session is a UI routing hint only: every shop RPC still authorizes on the database.
 * Never treat a failed shop lookup as an empty shop list, or failed account checks as permission.
 */
export async function loadBarberStart<T>(deps: StartupDeps<T>): Promise<StartResult<T>> {
  const session = await deps.readSession();
  if (!session || session.user.is_anonymous) return { signedIn: false };
  const shops = await deps.readShops();
  if (shops.length) return { signedIn: true, shops, gmail: true, phoneOk: true };
  const [gmail, ways] = await Promise.all([deps.readGmail(), deps.readWays()]);
  return { signedIn: true, shops, gmail, phoneOk: ways.login === 'phone' || !!ways.phone };
}
