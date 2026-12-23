'use client';
import Link from 'next/link';
import CustomerHome from '@/components/CustomerHome';
import Icon from '@/components/Icon';
import { useOptionalSession } from '@/lib/session';
import { useT } from '@/lib/prefs-context';

export type ExploreShop = { id: string; slug: string; name: string; place: string; photo: string | null; rating: number | null; minPrice: number | null };
type Props = { shops: ExploreShop[]; areas: { slug: string; name: string }[] };

/** The shops and areas the server put in the page. */
function ExploreShops({ shops, areas }: Props) {
  const t = useT();
  return (
    <>
      {shops.length > 0 && (
        <section className="grid gap-2.5" aria-labelledby="explore-shops">
          <h2 id="explore-shops" className="h3">{t('حلاقين على احلقلي')}</h2>
          <div className="area-list">
            {shops.map((s) => (
              <Link key={s.id} href={`/s/${s.slug}`} prefetch={false} className="area-shop">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s.photo ? <img src={s.photo} alt="" loading="lazy" /> : <span className="ph"><Icon name="scissors" size={26} /></span>}
                <span className="grid">
                  <b>{t(s.name)}</b>
                  {s.place && <span className="small muted">{s.place}</span>}
                  <span className="small">{s.rating != null ? `★ ${s.rating.toFixed(1)}` : t('لسه مفيش تقييمات')}{s.minPrice != null && <> · {t('من')} {s.minPrice} {t('جنيه')}</>}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {areas.length > 0 && (
        <section className="grid gap-2" aria-labelledby="explore-areas">
          <h2 id="explore-areas" className="h3">{t('حلاقين حسب المنطقة')}</h2>
          <div className="area-links">{areas.map((a) => <Link key={a.slug} href={`/area/${a.slug}`} prefetch={false} className="chip">{t('حلاق في {area}', { area: t(a.name) })}</Link>)}</div>
        </section>
      )}
    </>
  );
}

/**
 * «اكتشف»: the server's shops until this device's saved state loads, then the real screen. The list stays under the
 * location question, so a visitor (and Google, which runs the scripts) still sees shops before choosing a place.
 */
export default function ExploreEntry(props: Props) {
  const t = useT();
  const list = <ExploreShops {...props} />;
  if (useOptionalSession()) return <CustomerHome explore first={list} />;
  return (
    <div className="c-pad explore-page compact-home">
      <h1 className="title home-q">{t('احجز دورك عند الحلاق')}</h1>
      {list}
    </div>
  );
}