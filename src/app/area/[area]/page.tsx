import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { AREA_PAGES, SITE, areaBySlug, liveAreaPages, type LiveArea } from '@/lib/area-pages';
import Icon from '@/components/Icon';
import { SeoFooter, SeoHeader } from '@/components/landing/SeoChrome';

/**
 * «حلاق في <المنطقة>»: a page per area so people find احلقلي on Google.
 * Lists real احلقلي shops near the area (no Google data stored, no test shops), rebuilt every 10 minutes.
 */
export const revalidate = 600;
export const dynamicParams = false;
export function generateStaticParams() { return AREA_PAGES.map((a) => ({ area: a.slug })); }

type Shop = { id: string; slug: string; name: string; area: string; distance_km: number; rating_avg: number; rating_count: number;
  is_open: boolean; photo: string | null; min_price: number | null; hours: string; everywhere: boolean };

async function shopsNear(lat: number, lng: number): Promise<Shop[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  try {
    const { data } = await createClient(url, key, { auth: { persistSession: false } }).rpc('nearby_shops', { p_lat: lat, p_lng: lng, p_radius_km: 6 });
    return ((data ?? []) as Shop[]).filter((s) => !s.everywhere).slice(0, 30);
  } catch { return []; }
}

/** Areas with live shops, for «مناطق تانية» (owner, 2026-12-09: suggest only areas احلقلي is in). */
async function liveAreas(): Promise<LiveArea[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  try {
    const { data } = await createClient(url, key, { auth: { persistSession: false } }).rpc('areas_live');
    return (data ?? []) as LiveArea[];
  } catch { return []; }
}

export async function generateMetadata({ params }: { params: Promise<{ area: string }> }): Promise<Metadata> {
  const a = areaBySlug((await params).area);
  if (!a) return {};
  const title = `حلاق في ${a.name} · احجز دورك أونلاين | احلقلي`;
  const description = `أقرب حلاقين في ${a.name}: الأسعار والمواعيد والتقييمات، واحجز دورك أو ميعاد من غير ما تستنى.`;
  return { title, description, alternates: { canonical: `${SITE}/area/${a.slug}` }, openGraph: { title, description, url: `${SITE}/area/${a.slug}`, locale: 'ar_EG', type: 'website' } };
}

export default async function AreaPage({ params }: { params: Promise<{ area: string }> }) {
  const a = areaBySlug((await params).area);
  if (!a) notFound();
  const [shops, live] = await Promise.all([shopsNear(a.lat, a.lng), liveAreas()]);
  const others = liveAreaPages(live).filter((x) => x.slug !== a.slug);
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'ItemList', name: `حلاقين في ${a.name}`,
        itemListElement: shops.map((s, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/s/${s.slug}`, name: s.name })) },
      // LP3-06: احلقلي › حلاق في <المنطقة>
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'احلقلي', item: SITE },
        { '@type': 'ListItem', position: 2, name: `حلاق في ${a.name}`, item: `${SITE}/area/${a.slug}` },
      ] },
    ],
  };
  return (
    <div className="signature" dir="rtl" lang="ar">
    <SeoHeader cta={{ href: '/explore', label: 'شوف الحلاقين القريبين منك' }} />
    <main id="main" tabIndex={-1} className="dash-inner" style={{ maxWidth: 760, paddingBlock: 16 }}>
      {/* shop names are typed by barbers: escape «<» so a name like «</script>…» can't close the tag and run code */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <header className="area-hero">
        <h1 className="title big">حلاق في {a.name}</h1>
        <p className="muted">احجز دورك عند أقرب حلاق في {a.name} من غير ما تستنى في المحل. شوف الأسعار والمواعيد والتقييمات، واحجز دلوقتي أو اختار ميعاد.</p>
      </header>
      {shops.length ? (
        <section className="area-list" aria-label={`حلاقين في ${a.name}`}>
          {shops.map((s) => (
            <Link key={s.id} href={`/s/${s.slug}`} className="area-shop">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s.photo ? <img src={s.photo} alt={s.name} loading="lazy" /> : <span className="ph"><Icon name="scissors" size={26} /></span>}
              <span className="grid">
                <b>{s.name}</b>
                <span className="small muted">{s.area} · {s.distance_km.toLocaleString('ar-EG', { maximumFractionDigits: 1 })} كم</span>
                <span className="small">{s.rating_count ? <>★ {Number(s.rating_avg).toFixed(1)} ({s.rating_count})</> : 'جديد على احلقلي'}{s.min_price != null ? ` · من ${s.min_price} جنيه` : ''}</span>
              </span>
              <span className={`pill ${s.is_open ? 'ok' : 'off'}`}>{s.is_open ? 'مفتوح' : 'مقفول'}</span>
            </Link>
          ))}
        </section>
      ) : (
        <div className="empty-ico"><Icon name="store" size={40} /><span>احلقلي لسه بيبدأ في {a.name}. عندك محل هنا؟ سجّله على احلقلي.</span><Link className="btn sm" href="/barbers">سجّل محلك</Link></div>
      )}
      {others.length > 0 && <section className="grid gap-2" style={{ marginTop: 24 }}>
        <h2 className="h3">مناطق تانية</h2>
        <div className="area-links">{others.map((x) => <Link key={x.slug} href={`/area/${x.slug}`} className="chip">حلاق في {x.name}</Link>)}</div>
      </section>}
      <section className="card grid gap-2" style={{ marginTop: 24 }}>
        <h2 className="h3">إزاي احلقلي بيشتغل؟</h2>
        <p className="small" style={{ margin: 0 }}>1. اختار الحلاق الأقرب ليك وشوف أسعاره وصوره. 2. احجز دلوقتي أو اختار يوم وساعة. 3. المحل يأكد، وإحنا نبلغك لما دورك يقرّب.</p>
      </section>
    </main>
    <SeoFooter />
    </div>
  );
}
