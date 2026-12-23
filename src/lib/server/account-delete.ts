import 'server-only';
import { logLine } from './db-down';
import { admin } from './otp';

const BUCKET = 'shop-photos';

export type DeleteResult = { already: boolean; shops: string[]; photos: string[]; bookings_cancelled?: number; invoices_voided?: number; team_unlinked?: number; chairs_unlinked?: number };
type Db = ReturnType<typeof admin>;

/**
 * Retires a deleted account's Supabase Auth login via the official soft-delete API
 * (shouldSoftDelete = true). Keeps the auth.users row for historical foreign keys, detaches
 * social identities (Google/Facebook/Apple) so re-registration creates a fresh user, frees
 * email/phone, and revokes sessions. Safe to repeat on an already soft-deleted user.
 */
export async function retireAuthLogin(db: Db, user: string): Promise<boolean> {
  await db.auth.admin.updateUserById(user, {
    user_metadata: { name: null, phone: null, role: null, deleted: true },
  }).catch(() => {});
  const { error } = await db.auth.admin.deleteUser(user, true);
  if (!error) return true;
  const err = error as { status?: number; code?: string };
  if (err.status === 404 || err.code === 'user_not_found') return true;
  const existing = await db.auth.admin.getUserById(user).catch(() => null);
  const deletedAt = (existing?.data?.user as { deleted_at?: string | null } | undefined)?.deleted_at;
  return !!deletedAt;
}

/**
 * After the database deleted an account (admin_delete_account or account_delete_due): the login is
 * soft-deleted via Supabase Auth (detaching social identities and preserving historical FKs), then
 * the closed shops' stored photos and the person's barber photos are removed. Safe to repeat.
 */
export async function finishAccountDeletion(db: Db, user: string, r: DeleteResult): Promise<{ login: boolean; photosLeft: boolean }> {
  const login = await retireAuthLogin(db, user);
  if (!login) return { login: false, photosLeft: true };
  const shops = r.shops ?? [];
  return { login: true, photosLeft: !(await removeShopPhotos(db, [...shops, ...await draftFolders(db, shops)], r.photos ?? [])) };
}

/** Photos the team uploaded before the owner claimed the shop sit in a folder named after the draft. */
export async function draftFolders(db: Db, shops: string[]): Promise<string[]> {
  if (!shops.length) return [];
  const { data, error } = await db.from('shop_drafts').select('id').in('claimed_shop_id', shops);
  if (error) console.error('draft photo folders: lookup failed', error.code);
  return (data ?? []).map((d) => d.id as string);
}

/** Removes every stored photo of these shops (their folders) and the given photo links. True when all went. */
export async function removeShopPhotos(db: Db, shops: string[], links: string[] = []): Promise<boolean> {
  try {
    const paths: string[] = [];
    for (const shop of shops) {
      for (let page = 0; page < 20; page++) {
        const { data: files, error: le } = await db.storage.from(BUCKET).list(shop, { limit: 100, offset: page * 100 });
        if (le) throw le;
        paths.push(...(files ?? []).map((f) => `${shop}/${f.name}`));
        if (!files || files.length < 100) break;
      }
    }
    for (const link of links) {
      const p = link.split(`/object/public/${BUCKET}/`)[1];
      if (p && !paths.includes(p)) paths.push(decodeURIComponent(p));
    }
    for (let i = 0; i < paths.length; i += 100) {
      const { error: re } = await db.storage.from(BUCKET).remove(paths.slice(i, i + 100));
      if (re) throw re;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Barbers and owners who asked to delete their account (R8.12): once the 30-day recovery period is over, the
 * minute cron deletes them here. A withdrawn request is skipped by the database. Errors never stop the cron.
 */
export async function flushDueAccountDeletions() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const db = admin();
    const { data: due, error } = await db.rpc('account_deletions_due', { p_limit: 5 });
    if (error) { console.error(logLine(`account deletion: listing due failed: ${error.message}`)); return; }
    if (!Array.isArray(due)) return;
    for (const user of due as string[]) {
      const { data, error: de } = await db.rpc('account_delete_due', { p_user: user });
      if (de) { console.error(logLine(`account deletion: delete step failed: ${de.message}`)); continue; }
      if (!data) continue;
      const done = await finishAccountDeletion(db, user, data as DeleteResult);
      if (!done.login) console.error('account deletion: login step failed');
      if (done.photosLeft) console.error('account deletion: photo clean-up failed');
    }
  } catch (e) { console.error(`account deletion: run failed: ${(e as Error).message}`); }   // the next run tries again
}
