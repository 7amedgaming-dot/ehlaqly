'use client';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import Icon from '@/components/Icon';
import { call, hasSession, sb, sbAvailable } from '@/lib/sb';
import { usePrefs } from './PrefsProvider';
import { chooseStars, DEFAULT_SUGGESTIONS, REVIEW_STARS, suggestionsFromRows, toggleReviewTag, type ReviewChoice, type ReviewStars, type Suggestions } from './visit-review';
import { useT } from '@/components/PrefsProvider';

/** The admin's current suggestions (three per star), from the database; the plan's defaults until they load. */
function useSuggestions(): Suggestions {
  const [list, setList] = useState<Suggestions>(DEFAULT_SUGGESTIONS);
  useEffect(() => {
    if (!sbAvailable) return;
    void sb().from('review_suggestions').select('stars,pos,text_ar,text_en')
      .then(({ data }) => { if (data?.length) setList(suggestionsFromRows(data)); });
  }, []);
  return list;
}

export type MyReview = { stars: number; tags: string[]; comment: string; at: string; edited_at: string | null; can_edit: boolean };

/** Stars + optional suggestions (several) and comment for one finished visit. With `initial`, it edits the customer's review. */
export function RateForm({ ticketId, shop, onDone, initial, onCancel }: { ticketId: string; shop?: string; onDone?: () => void; initial?: MyReview; onCancel?: () => void }) {
  const { t, prefs } = usePrefs();
  const id = useId();
  const list = useSuggestions();
  const [choice, setChoice] = useState<ReviewChoice>(() => ({ stars: (initial?.stars ?? 0) as ReviewStars | 0, tags: initial?.tags ?? [] }));
  const { stars, tags } = choice;
  const [comment, setComment] = useState(initial?.comment ?? '');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [err, setErr] = useState<string | null>(null);
  if (state === 'done') return <p className="note ok" role="status"><Icon name="check" size={18} /><span>{t(initial ? 'تقييمك اتعدّل.' : 'شكرًا! تقييمك اتسجل.')}</span></p>;
  const send = async () => {
    if (!stars || state === 'busy') return;
    setState('busy'); setErr(null);
    try { await call('rate_visit', { p_ticket: ticketId, p_stars: stars, p_comment: comment, p_tags: tags }); setState('done'); onDone?.(); }
    catch (e) { setErr((e as Error).message); setState('idle'); }
  };
  // a saved suggestion the admin changed since: still shown (and kept if the stars stay the same)
  const chips = stars ? [...list[stars], ...tags.filter((x) => !list[stars].some((s) => s.ar === x)).map((x) => ({ ar: x, en: t(x) }))] : [];
  return (
    <fieldset className="card grid gap-3 rate-card" disabled={state === 'busy'}>
      <b id={`${id}-title`}>{initial ? t('عدّل تقييمك') : shop ? t('إيه رأيك في {name}؟', { name: shop }) : t('إيه رأيك في الحلاقة؟')}</b>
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
            <b className="small" id={`${id}-suggestions`}>{t('تعليقات مقترحة')} <span className="muted">{t('(اختار أكتر من واحد لو حابب)')}</span></b>
            <div className="chips" role="group" aria-labelledby={`${id}-suggestions`}>
              {chips.map((s) => (
                <button key={s.ar} type="button" aria-pressed={tags.includes(s.ar)} className={`chip${tags.includes(s.ar) ? ' on' : ''}`}
                  onClick={() => setChoice((x) => (x.tags.includes(s.ar) ? { ...x, tags: x.tags.filter((y) => y !== s.ar) } : toggleReviewTag(x, s.ar, list)))}>
                  {prefs.lang === 'en' ? s.en : s.ar}</button>
              ))}
            </div>
          </div>
          <textarea className="input" rows={2} maxLength={500} aria-label={t('اكتب تعليق (لو حابب)')} placeholder={t('اكتب تعليق (لو حابب)')} value={comment} onChange={(e) => setComment(e.target.value)} />
        </>
      )}
      {err && <p className="err" role="alert">{t(err)}</p>}
      <div className={`actions${onCancel ? ' two' : ''}`}>
        <button type="button" className="btn" disabled={!stars} onClick={send}>{state === 'busy' ? t('بنبعت...') : t(initial ? 'احفظ التعديل' : 'ابعت التقييم')}</button>
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>{t('رجوع')}</button>}
      </div>
    </fieldset>
  );
}

/** The customer's own review of a finished visit, with «عدّل» (within 30 days). */
export function MyVisitReview({ ticketId }: { ticketId: string }) {
  const { t, prefs } = usePrefs();
  const [mine, setMine] = useState<MyReview | null>(null);
  const [editing, setEditing] = useState(false);
  const load = () => call<MyReview | null>('my_review', { p_ticket: ticketId }).then(setMine).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [ticketId]);
  if (!mine) return null;
  if (editing) return <RateForm ticketId={ticketId} initial={mine} onDone={() => { setEditing(false); void load(); }} onCancel={() => setEditing(false)} />;
  const date = (iso: string) => new Date(iso).toLocaleDateString(prefs.lang === 'en' ? 'en-GB' : 'ar-EG', { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });
  return (
    <section className="card grid gap-2">
      <div className="between"><b>{t('تقييمك')}</b><span className="stars-row" aria-label={t('نجوم التقييم: {n}', { n: mine.stars })}>{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= mine.stars ? 'on' : ''} aria-hidden="true">★</i>)}</span></div>
      {mine.comment && <p style={{ margin: 0 }}>{mine.comment}</p>}
      {mine.tags.length > 0 && <div className="chips">{mine.tags.map((x) => <span key={x} className="pill app">{t(x)}</span>)}</div>}
      <span className="muted small">{mine.edited_at ? t('اتعدّل في {date}', { date: date(mine.edited_at) }) : date(mine.at)}</span>
      {mine.can_edit && <button type="button" className="btn ghost sm" onClick={() => setEditing(true)}><Icon name="edit" size={16} />{t('عدّل تقييمك')}</button>}
    </section>
  );
}

/** On the customer's home: the last finished visit that isn't rated yet. */
export default function RateLastVisit() {
  const t = useT();
  const [v, setV] = useState<{ ticket_id: string; shop: string; slug: string } | null>(null);
  useEffect(() => {
    if (!sbAvailable) return;
    void hasSession().then((yes) => { if (yes) call<typeof v>('my_unrated').then(setV).catch(() => {}); });
  }, []);
  if (!v) return null;
  return (
    <section className="grid gap-2" aria-label={t('قيّم آخر زيارة')}>
      <RateForm ticketId={v.ticket_id} shop={v.shop} />
      <Link href={`/s/${v.slug}`} className="muted small underline">{t('صفحة المحل')}</Link>
    </section>
  );
}
