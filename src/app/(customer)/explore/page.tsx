import type { Metadata } from 'next';
import { createClient } from '@supabase/supabase-js';
import ExploreEntry, { type ExploreShop } from '@/components/ExploreEntry';
import { SITE, liveAreaPages, type LiveArea } from '@/lib/area-pages';

/**
 * «اكتشف»: nearby barbers (the customer layout already adds the bottom bar).
 * The first shops and the live areas are in the HTML itself, rebuilt every 10 minutes like the area pages, so Google and
 * a slow phone get a real page before any script runs.
 */
export const revalidate = 600;

const title = 'حلاقين قريبين منك · احجز دورك أونلاين | احلقلي';
const description = 'شوف الحلاقين على احلقلي بأسعارهم وتقييماتهم، واحجز دورك أو ميعاد من غير ما تستنى في المحل.';
export const metadata: Metadata = {
  title, description,
  alternates: { canonical: '/explore' },
  openGraph: { type: 'website', url: '/explore', siteName: 'احلقلي', locale: 'ar_EG', title, description,
    images: [{ url: '/brand/logo.png', width: 1254, height: 1254, alt: 'احلقلي' }] },
};

type DbShop = { id: string; slug: string; name: string; area: string; city_name?: string | null; photo: string | null;
  rating_avg: number; rating_count: number; min_price: number | null; everywhere: boolean };

/** One read-only lookup as a visitor, asked twice at most (the shared database stalls now and then). */
async function lookup<T>(fn: string): Promise<T | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const db = createClient(url, key, { auth: { persistSession: false } });
  for (let i = 0; i < 2; i++) {
    try {
      const { data, error } = await db.rpc(fn).abortSignal(AbortSignal.timeout(5000));
      if (!error) return data as T;
    } catch { /* ask once more */ }
  }
  console.error(`explore: ${fn} failed`);
  return null;   // the page still works: the browser loads the list itself
}

export default async function ExplorePage() {
  const [found, live] = await Promise.all([lookup<{ shops: DbShop[] }>('shops_search'), lookup<LiveArea[]>('areas_live')]);
  // no «open now» here: the page can be 10 minutes old
  const shops: ExploreShop[] = (found?.shops ?? []).filter((s) => !s.everywhere).map((s) => ({
    id: s.id, slug: s.slug, name: s.name, place: [s.area, s.city_name].filter(Boolean).join(' · '), photo: s.photo,
    rating: s.rating_count ? Number(s.rating_avg) : null, minPrice: s.min_price,
  }));
  const areas = liveAreaPages(live ?? []).map((a) => ({ slug: a.slug, name: a.name }));
  const ld = {
    '@context': 'https://schema.org', '@type': 'ItemList', name: 'حلاقين على احلقلي',
    itemListElement: shops.map((s, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/s/${s.slug}`, name: s.name })),
  };
  return <>
    {/* shop names are typed by barbers: escape «<» so a name can't close the tag and run code */}
    {shops.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />}
    <ExploreEntry shops={shops} areas={areas} />
  </>;
}