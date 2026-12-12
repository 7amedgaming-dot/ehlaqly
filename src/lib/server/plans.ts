import 'server-only';
import type { PublicPlan } from '@/lib/plans';

/**
 * Plans with prices for server-rendered pages (/barbers, /terms), straight from the database (plans_public,
 * public on purpose). Cached for 5 minutes, so a price change shows up within minutes without a deploy.
 * null when the database can't be reached: the page then says prices are unavailable instead of guessing.
 */
export async function getPlans(): Promise<PublicPlan[] | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/plans_public`, {
      method: 'POST',
      headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' },
      body: '{}',
      next: { revalidate: 300 },
    });
    if (!res.ok) { console.error('plans_public failed:', res.status); return null; }
    const list = (await res.json()) as PublicPlan[];
    return Array.isArray(list) && list.length ? list : null;
  } catch {
    console.error('plans_public failed: network');
    return null;
  }
}
