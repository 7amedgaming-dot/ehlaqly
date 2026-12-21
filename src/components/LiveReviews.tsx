'use client';
import { useCallback, useEffect, useState } from 'react';
import { softFail } from '@/components/ui';
import SafetyActions from '@/components/SafetyActions';
import { call } from '@/lib/sb';
import { usePrefs } from '@/lib/prefs-context';
import type { ReviewSort } from './visit-review';

type Review = { id: string; stars: number; comment: string; tags: string[]; tags_en?: string[]; at: string; edited_at?: string | null; name: string };
const Stars = ({ n }: { n: number }) => (
  <span className="stars-row" role="img" aria-label={`${n} من 5 نجوم`}>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? 'on' : ''} aria-hidden="true">★</i>)}</span>
);
const SORTS: { k: ReviewSort; label: string }[] = [{ k: 'new', label: 'الأحدث' }, { k: 'high', label: 'الأعلى' }, { k: 'low', label: 'الأقل' }];

/** Real reviews from customers who finished a visit through احلقلي: newest, highest or lowest first. */
export default function LiveReviews({ shopId, avg, count }: { shopId: string; avg: number; count: number }) {
  const { t, prefs } = usePrefs();
  const en = prefs.lang === 'en';
  const [list, setList] = useState<Review[] | null>(null);
  const [sort, setSort] = useState<ReviewSort>('new');
  const [all, setAll] = useState(false);
  const load = useCallback(() => call<Review[]>('shop_reviews', { p_shop: shopId, p_limit: 30, p_sort: sort }).then(setList).catch(softFail(setList, [])), [shopId, sort]);
  useEffect(() => { void load(); }, [load]);
  if (!list) return null;
  if (!list.length && sort === 'new') {
    return (
      <section className="card grid gap-1" style={{ padding: 16 }}>
        <b>{t('محل جديد على احلقلي')}</b>
        <span className="muted small">{t('لسه مفيش تقييمات. كن أول واحد يقيّم بعد ما تحلق.')}</span>
      </section>
    );
  }
  const shown = all ? list : list.slice(0, 3);
  const date = (iso: string) => new Date(iso).toLocaleDateString(en ? 'en-GB' : 'ar-EG', { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });
  return (
    <section className="card grid gap-3" aria-label={t('تقييمات الزباين')}>
      <div className="row"><b className="num" style={{ fontSize: 28 }}>{Number(avg).toFixed(1)}</b><Stars n={Math.round(avg)} /><span className="muted small">{t('{n} تقييم على احلقلي', { n: count.toLocaleString(en ? 'en' : 'ar-EG') })}</span></div>
      <div className="chips" role="group" aria-label={t('رتّب التقييمات')}>
        {SORTS.map((s) => <button key={s.k} type="button" className={`chip${sort === s.k ? ' on' : ''}`} aria-pressed={sort === s.k} onClick={() => setSort(s.k)}>{t(s.label)}</button>)}
      </div>
      {shown.map((r) => (
        <article key={r.id} className="review">
          <div className="row"><span className="av sm" aria-hidden="true">{r.name.charAt(0)}</span>
            <div className="flex-1"><b>{t(r.name)}</b><div className="row small"><Stars n={r.stars} />
              <span className="muted">{date(r.at)}{r.edited_at ? t(' · {v0}', { v0: t('اتعدّل في {date}', { date: date(r.edited_at) }) }) : ''}</span></div></div></div>
          {r.comment && <p style={{ margin: 0 }}>{r.comment}</p>}
          {r.id && <SafetyActions kind="review" id={r.id} onBlock={() => void load()} />}
          {r.tags?.length ? <div className="chips">{r.tags.map((tag, i) => (
            <span key={tag} className="pill app">{en ? (r.tags_en?.[i] && r.tags_en[i] !== tag ? r.tags_en[i] : t(tag)) : tag}</span>
          ))}</div> : null}
        </article>
      ))}
      {list.length > 3 && <button className="btn ghost" onClick={() => setAll((v) => !v)}>{all ? t('أقل') : t('كل التقييمات ({n})', { n: list.length })}</button>}
    </section>
  );
}
