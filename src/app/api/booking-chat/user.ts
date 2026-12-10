import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** The signed-in caller's own Supabase client (their token, so every RPC runs the database's own checks), or null. */
export async function userClient(req: Request): Promise<{ db: SupabaseClient; uid: string } | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !anon) return null;
  const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const uid = (await db.auth.getUser(token)).data.user?.id;
  return uid ? { db, uid } : null;
}
