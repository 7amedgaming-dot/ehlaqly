import { admin } from '@/lib/server/otp';
import { requestUser } from '@/lib/server/accounts';

/**
 * The person just signed in with Google / Facebook for the first time but already has an احلقلي
 * account (by phone). The empty account that the provider sign-in made is removed, so they can sign
 * in with their phone and link Google / Facebook there — one person, one account.
 * Only the caller's own account, only if it is brand new: no profile, no phone or e-mail password
 * identity, made in the last 30 minutes. Anything else is refused.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const me = await requestUser(req);
  if (!me) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const db = admin();
  const { data, error: userError } = await db.auth.admin.getUserById(me.id);
  if (userError) return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 502 });
  const u = data.user;
  if (!u) return Response.json({ error: 'not found' }, { status: 404 });
  const providers = (u.identities ?? []).map((i) => i.provider);
  const social = providers.length > 0 && providers.every((p) => p === 'google' || p === 'facebook' || p === 'apple');
  const age = Date.now() - new Date(u.created_at).getTime();
  const recent = age >= 0 && age < 30 * 60_000;
  const { data: prof, error: profileError } = await db.from('profiles').select('id').eq('id', me.id).maybeSingle();
  // Fail closed: never delete a sign-in if the profile lookup did not succeed.
  if (profileError) return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 502 });
  if (!social || !recent || prof) return Response.json({ error: 'مينفعش نشيل الحساب ده.' }, { status: 409 });
  const { error } = await db.auth.admin.deleteUser(me.id);
  if (error) { console.error('discard social: delete failed'); return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 502 }); }
  return Response.json({ removed: true });
}
