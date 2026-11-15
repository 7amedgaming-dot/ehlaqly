'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, hasSession, sbAvailable } from '@/lib/sb';

const TAGS = ['حلاقة نضيفة', 'في الميعاد', 'المحل نضيف', 'أسعار حلوة', 'معاملة كويسة'];

/** Stars + optional tags and comment for one finished visit. */
export function RateForm({ ticketId, shop, onDone }: { ticketId: string; shop?: string; onDone?: () => void }) {
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [err, setErr] = useState<string | null>(null);
  if (state === 'done') return <p className="note ok"><Icon name="check" size={18} /><span>شكرًا! تقييمك اتسجل.</span></p>;
  const send = async () => {
    if (!stars) return setErr('اختار عدد النجوم.');
    setState('busy'); setErr(null);
    try { await call('rate_visit', { p_ticket: ticketId, p_stars: stars, p_comment: comment, p_tags: tags }); setState('done'); onDone?.(); }
    catch (e) { setErr((e as Error).message); setState('idle'); }
  };
  return (
    <div className="card grid gap-3 rate-card">
      <b>{shop ? `إيه رأيك في ${shop}؟` : 'إيه رأيك في الحلاقة؟'}</b>
      <div className="star-pick" role="radiogroup" aria-label="التقييم">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} نجوم`}
            className={n <= stars ? 'on' : ''} onClick={() => setStars(n)}>★</button>
        ))}
      </div>
      {stars > 0 && (
        <>
          <div className="chips">{TAGS.map((t) => (
            <button key={t} type="button" className={`chip${tags.includes(t) ? ' on' : ''}`}
              onClick={() => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t].slice(0, 5)))}>{t}</button>
          ))}</div>
          <textarea className="input" rows={2} maxLength={500} placeholder="اكتب تعليق (لو حابب)" value={comment} onChange={(e) => setComment(e.target.value)} />
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn" disabled={state === 'busy'} onClick={send}>{state === 'busy' ? 'بنبعت...' : 'ابعت التقييم'}</button>
    </div>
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
