'use client';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import Icon from '@/components/Icon';
import { call, hasSession, sbAvailable } from '@/lib/sb';
import { useT } from './PrefsProvider';
import { chooseStars, REVIEW_STARS, REVIEW_TAGS, toggleReviewTag, type ReviewChoice } from './visit-review';

/** Stars + optional tags and comment for one finished visit. */
export function RateForm({ ticketId, shop, onDone }: { ticketId: string; shop?: string; onDone?: () => void }) {
  const t = useT();
  const id = useId();
  const [choice, setChoice] = useState<ReviewChoice>({ stars: 0, tags: [] });
  const { stars, tags } = choice;
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [err, setErr] = useState<string | null>(null);
  if (state === 'done') return <p className="note ok" role="status"><Icon name="check" size={18} /><span>{t('شكرًا! تقييمك اتسجل.')}</span></p>;
  const send = async () => {
    if (!stars || state === 'busy') return;
    setState('busy'); setErr(null);
    try { await call('rate_visit', { p_ticket: ticketId, p_stars: stars, p_comment: comment, p_tags: tags }); setState('done'); onDone?.(); }
    catch (e) { setErr((e as Error).message); setState('idle'); }
  };
  return (
    <fieldset className="card grid gap-3 rate-card" disabled={state === 'busy'}>
      <b id={`${id}-title`}>{shop ? t('إيه رأيك في {name}؟', { name: shop }) : t('إيه رأيك في الحلاقة؟')}</b>
      <div className="star-pick" role="radiogroup" aria-labelledby={`${id}-title`}>
        {REVIEW_STARS.map((n) => (
          <label key={n} className={`rating-star${n <= stars ? ' on' : ''}`}>
            <input className="sr-only" type="radio" name={id} checked={stars === n}
              aria-label={n === 1 ? t('نجمة واحدة') : t('نجوم التقييم: {n}', { n })} onChange={() => setChoice((x) => chooseStars(x, n))} />
            <span aria-hidden="true">★</span>
          </label>
        ))}
      </div>
      {stars !== 0 && (
        <>
          <div className="grid gap-2">
            <b className="small" id={`${id}-suggestions`}>{t('تعليقات مقترحة')}</b>
            <div className="chips" role="group" aria-labelledby={`${id}-suggestions`}>
              {REVIEW_TAGS[stars].map((tag) => (
                <button key={tag} type="button" aria-pressed={tags.includes(tag)} className={`chip${tags.includes(tag) ? ' on' : ''}`}
                  onClick={() => setChoice((x) => toggleReviewTag(x, tag))}>{t(tag)}</button>
              ))}
            </div>
          </div>
          <textarea className="input" rows={2} maxLength={500} aria-label={t('اكتب تعليق (لو حابب)')} placeholder={t('اكتب تعليق (لو حابب)')} value={comment} onChange={(e) => setComment(e.target.value)} />
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <button type="button" className="btn" disabled={!stars} onClick={send}>{state === 'busy' ? t('بنبعت...') : t('ابعت التقييم')}</button>
    </fieldset>
  );
}

/** On the customer's home: the last finished visit that isn't rated yet. */
export default function RateLastVisit() {
  const [v, setV] = useState<{ ticket_id: string; shop: string; slug: string } | null>(null);
  useEffect(() => {
    if (!sbAvailable) return;
    void hasSession().then((yes) => { if (yes) call<typeof v>('my_unrated').then(setV).catch(() => {}); });
  }, []);
  if (!v) return null;
  return (
    <section className="grid gap-2" aria-label="قيّم آخر زيارة">
      <RateForm ticketId={v.ticket_id} shop={v.shop} />
      <Link href={`/s/${v.slug}`} className="muted small underline">صفحة المحل</Link>
    </section>
  );
}
