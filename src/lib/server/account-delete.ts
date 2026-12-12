import 'server-only';
import { admin } from './otp';

const BUCKET = 'shop-photos';

export type DeleteResult = { already: boolean; shops: string[]; photos: string[]; bookings_cancelled?: number; invoices_voided?: number; team_unlinked?: number; chairs_unlinked?: number };
type Db = ReturnType<typeof admin>;

/**
 * After the database deleted an account (admin_delete_account or account_delete_due): the login is disabled for good
 * and its sign-in address renamed (the phone can make a new account), then the closed shops' stored photos and the
 * person's barber photos are removed. Safe to repeat. Returns whether the login step worked and whether photos are left.
 */
export async function finishAccountDeletion(db: Db, user: string, r: DeleteResult): Promise<{ login: boolean; photosLeft: boolean }> {
  const { error } = await db.auth.admin.updateUserById(user, {
    email: `deleted-${user}@deleted.ehlaqly.app`, email_confirm: true, ban_duration: '876000h',
    user_metadata: { name: null, phone: null, role: null, deleted: true },
  });
  if (error) return { login: false, photosLeft: true };
  return { login: true, photosLeft: !(await removeShopPhotos(db, r.shops ?? [], r.photos ?? [])) };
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
    if (error) { console.error(`account deletion: listing due failed: ${error.message}`); return; }
    if (!Array.isArray(due)) return;
    for (const user of due as string[]) {
      const { data, error: de } = await db.rpc('account_delete_due', { p_user: user });
      if (de) { console.error(`account deletion: delete step failed: ${de.message}`); continue; }
      if (!data) continue;
      const done = await finishAccountDeletion(db, user, data as DeleteResult);
      if (!done.login) console.error('account deletion: login step failed');
      if (done.photosLeft) console.error('account deletion: photo clean-up failed');
    }
  } catch (e) { console.error(`account deletion: run failed: ${(e as Error).message}`); }   // the next run tries again
}
