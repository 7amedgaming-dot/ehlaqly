'use client';
import { useState } from 'react';
import type { Shop } from '@/lib/types';
import { dayLabel } from '@/lib/format';

const Stars = ({ n, size = 16 }: { n: number; size?: number }) => (
  <span className="stars-row" style={{ fontSize: size }} aria-label={`${n} من 5 نجوم`}>
    {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= Math.round(n) ? 'on' : ''} aria-hidden="true">★</i>)}
  </span>
);

/** Reviews from the app. The initial shop data is only for the interactive demo. */
export default function ShopReviews({ shop, now }: { shop: Shop; now: number }) {
  const [all, setAll] = useState(false);
  if (!shop.reviewsCount) {
    return <div className="card empty" style={{ padding: 18 }}>⭐ لسه مفيش تقييمات. كن أول واحد يقيّم بعد ما تحلق.</div>;
  }
  const shown = all ? shop.reviews : shop.reviews.slice(0, 3);
  return (
    <div className="card grid gap-3">
      <div className="rating-sum">
        <div className="rating-big">
          <b className="num">{shop.rating.toFixed(1)}</b>
          <Stars n={shop.rating} size={18} />
          <span className="muted small num">{shop.reviewsCount} تقييم</span>
        </div>
        <p className="muted small">تقييم المحل داخل احلقلي</p>
      </div>
      <p className="demo-review-note">بيانات التقييمات هنا تجريبية للتصميم. التقييمات الحقيقية هتظهر لما التطبيق يتربط بالحلاقين والعملاء.</p>
      {shown.map((r, i) => (
        <article key={i} className="review">
          <div className="row">
            <span className="av sm" aria-hidden="true">{r.name.charAt(0)}</span>
            <div className="flex-1"><b>{r.name}</b><div className="row small"><Stars n={r.stars} size={14} />{r.at && <span className="muted">{dayLabel(r.at, now)}</span>}</div></div>
          </div>
          {r.text && <p>{r.text}</p>}
          {r.tags?.length ? <div className="chips">{r.tags.map((t) => <span key={t} className="pill app">{t}</span>)}</div> : null}
        </article>
      ))}
      {shop.reviews.length > 3 && (
        <button className="btn ghost" onClick={() => setAll((v) => !v)}>{all ? 'أقل' : `شوف كل التعليقات (${shop.reviews.length})`}</button>
      )}
    </div>
  );
}
