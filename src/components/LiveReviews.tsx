'use client';
import { useEffect, useState } from 'react';
import { call } from '@/lib/sb';

type Review = { stars: number; comment: string; tags: string[]; at: string; name: string; reply?: string | null };
const Stars = ({ n }: { n: number }) => (
  <span className="stars-row" aria-label={`${n} من 5 نجوم`}>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? 'on' : ''} aria-hidden="true">★</i>)}</span>
);

/** Real reviews from customers who finished a visit through احلقلي. */
export default function LiveReviews({ shopId, avg, count }: { shopId: string; avg: number; count: number }) {
  const [list, setList] = useState<Review[] | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => { call<Review[]>('shop_reviews', { p_shop: shopId, p_limit: 30 }).then(setList).catch(() => setList([])); }, [shopId]);
  if (!list) return null;
  if (!list.length) return <section className="card muted small" style={{ padding: 16 }}>لسه مفيش تقييمات على احلقلي. كن أول واحد يقيّم بعد ما تحلق.</section>;
  const shown = all ? list : list.slice(0, 3);
  return (
    <section className="card grid gap-3" aria-label="تقييمات الزباين">
      <div className="row"><b className="num" style={{ fontSize: 28 }}>{Number(avg).toFixed(1)}</b><Stars n={Math.round(avg)} /><span className="muted small">{count.toLocaleString('ar-EG')} تقييم على احلقلي</span></div>
      {shown.map((r, i) => (
        <article key={i} className="review">
          <div className="row"><span className="av sm" aria-hidden="true">{r.name.charAt(0)}</span>
            <div className="flex-1"><b>{r.name}</b><div className="row small"><Stars n={r.stars} /><span className="muted">{new Date(r.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' })}</span></div></div></div>
          {r.comment && <p style={{ margin: 0 }}>{r.comment}</p>}
          {r.reply && <p className="reply"><b>رد المحل:</b> {r.reply}</p>}
          {r.tags?.length ? <div className="chips">{r.tags.map((t) => <span key={t} className="pill app">{t}</span>)}</div> : null}
        </article>
      ))}
      {list.length > 3 && <button className="btn ghost" onClick={() => setAll((v) => !v)}>{all ? 'أقل' : `كل التقييمات (${list.length})`}</button>}
    </section>
  );
}
