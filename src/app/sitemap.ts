import type { MetadataRoute } from 'next';
import { createClient } from '@supabase/supabase-js';
import { AREA_PAGES, SITE } from '@/lib/area-pages';

/** Pages for Google: home, area pages and every live shop page. */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: MetadataRoute.Sitemap = [
    { url: SITE, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE}/explore`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${SITE}/barbers`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE}/app`, changeFrequency: 'monthly', priority: 0.7 },
    ...AREA_PAGES.map((a) => ({ url: `${SITE}/area/${a.slug}`, changeFrequency: 'daily' as const, priority: 0.7 })),
  ];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return fixed;
  try {
    const { data } = await createClient(url, key, { auth: { persistSession: false } })
      .from('shops').select('slug, everywhere').eq('is_verified', true).limit(5000);
    const shops = (data ?? []).filter((s: { everywhere: boolean }) => !s.everywhere)
      .map((s: { slug: string }) => ({ url: `${SITE}/s/${s.slug}`, changeFrequency: 'daily' as const, priority: 0.6 }));
    return [...fixed, ...shops];
  } catch { return fixed; }
}
