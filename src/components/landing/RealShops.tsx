'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePrefs } from '@/lib/prefs-context';
import { call } from '@/lib/sb';

type Proof = { shops: number | null; areas: number | null; cards: { slug: string; name: string; area: string | null; photo: string }[] };

/** LP3-05: real proof only. Counts come back null under the owner's floor (20 shops, 3 areas) and are then hidden;
 * cards are listed shops whose owner turned on «اعرض محلي في صفحة احلقلي الرئيسية». Nothing to show → no section. */
export default function RealShops() {
  const { prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const [p, setP] = useState<Proof | null>(null);
  useEffect(() => { void call<Proof>('landing_proof').then(setP).catch(() => {}); }, []);
  if (!p || (!p.shops && !p.areas && !p.cards?.length)) return null;
  const n = (v: number) => v.toLocaleString(en ? 'en-GB' : 'ar-EG');
  return <section id="real-shops" className="signature-section signature-wrap" aria-labelledby="signature-real-shops">
    <div className="signature-heading"><span className="signature-eyebrow">ON EHLAQLY</span><h2 id="signature-real-shops">{en ? 'Shops on Ehlaqly' : 'محلات على احلقلي'}</h2></div>
    {(!!p.shops || !!p.areas) && <div className="signature-proof-counts">
      {!!p.shops && <p><b>{n(p.shops)}</b> {en ? 'shops working on Ehlaqly' : 'محل شغال على احلقلي'}</p>}
      {!!p.areas && <p><b>{n(p.areas)}</b> {en ? 'areas available' : 'منطقة متاحة'}</p>}
    </div>}
    {!!p.cards?.length && <div className="signature-real-shops">
      {p.cards.map(c => <Link key={c.slug} href={`/s/${c.slug}`} data-lp="book:shops">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={c.photo} alt="" loading="lazy" decoding="async" />
        <b>{c.name}</b>{c.area && <span>{c.area}</span>}
      </Link>)}
    </div>}
  </section>;
}
