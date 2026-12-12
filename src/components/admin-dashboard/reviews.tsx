'use client';
import { useT } from '@/lib/prefs-context';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, sb } from '@/lib/sb';
import { useAdmin, n, day } from './shared';

/* ============================================================ reviews */
type Rev = { ticket_id: string; shop: string; shop_id: string; stars: number; comment: string; reply: string | null; hidden: boolean;
  hidden_reason?: string | null; at: string; edited_at?: string | null; name: string; reports: number; verified: boolean };

type RevPage = { summary: { n: number; avg: number | null; hidden: number; reported: number; by_stars: Record<string, number> }; items: Rev[] };

/** Admin 2.0 §17: every review, searched and filtered; hide or show again with a reason (kept in the audit log). No delete. */
export function AdminReviews() {
  const t = useT();
  const ok = useAdmin();
  const [f, setF] = useState({ q: '', stars: '', state: '' });
  const [page, setPage] = useState<RevPage | null>(null);
  const [more, setMore] = useState(false);
  const [hiding, setHiding] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [trail, setTrail] = useState<{ id: string; rows: { at: string; by: string; hidden: boolean; reason: string | null }[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const args = useCallback((before: string | null) => ({ p_q: f.q.trim() || null, p_stars: f.stars ? Number(f.stars) : null,
    p_state: f.state || null, p_before: before, p_limit: 50 }), [f]);
  const load = useCallback(() => call<RevPage>('admin_reviews_search', args(null))
    .then((p) => { setPage(p); setMore((p.items?.length ?? 0) === 50); }).catch((e) => setMsg((e as Error).message)), [args]);
  useEffect(() => { if (!ok) return; const h = setTimeout(() => void load(), 250); return () => clearTimeout(h); }, [ok, load]);
  if (!ok) return null;
  const list = page?.items ?? [];
  const older = async () => {
    try { const p = await call<RevPage>('admin_reviews_search', args(list.at(-1)?.at ?? null)); setPage({ summary: page!.summary, items: [...list, ...p.items] }); setMore(p.items.length === 50); }
    catch (e) { setMsg((e as Error).message); }
  };
  const hide = async (ticket: string, hidden: boolean, reason?: string) => {
    setMsg(null);
    try { await call('admin_review_hide', { p_ticket: ticket, p_hidden: hidden, p_reason: reason ?? null }); setHiding(null); setWhy(''); setTrail(null); await load(); }
    catch (e) { setMsg((e as Error).message); }
  };
  const showTrail = async (id: string) => {
    if (trail?.id === id) { setTrail(null); return; }
    try { setTrail({ id, rows: await call('admin_review_history', { p_ticket: id }) }); } catch (e) { setMsg((e as Error).message); }
  };
  const sum = page?.summary;
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="star" size={22} />{t('التقييمات')}</h2>
      <p className="note"><span>{t('بنخفي التقييم لو فيه شتيمة أو بيانات شخصية أو إعلان أو لو وهمي. التقييم السلبي لوحده مش سبب. كل إخفاء بسببه بيتسجل.')}</span></p>
      {sum && <div className="kpi-grid">
        <div className="kpi"><Icon name="star" size={20} /><b className="num">{sum.avg ?? '—'}</b><span>{t('متوسط التقييم الظاهر')}</span></div>
        <div className="kpi"><Icon name="chat" size={20} /><b className="num">{n(sum.n)}</b><span>{t('تقييم')}</span></div>
        <div className={`kpi${sum.reported ? ' warn' : ''}`}><Icon name="alert" size={20} /><b className="num">{n(sum.reported)}</b><span>{t('عليها بلاغ')}</span></div>
        <div className="kpi"><Icon name="eyeOff" size={20} /><b className="num">{n(sum.hidden)}</b><span>{t('مخفية')}</span></div>
      </div>}
      {sum && <div className="chips">{[5, 4, 3, 2, 1].map((k) => <span key={k} className="chip">{'★'.repeat(k)} <b className="num">{n(sum.by_stars[k] ?? 0)}</b></span>)}</div>}
      <div className="row wrap gap-2">
        <input className="input sm" type="search" value={f.q} maxLength={80} placeholder={t('دوّر باسم المحل أو الزبون')} aria-label={t('دوّر باسم المحل أو الزبون')} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select className="input sm" aria-label={t('النجوم')} value={f.stars} onChange={(e) => setF({ ...f, stars: e.target.value })}>
          <option value="">{t('كل النجوم')}</option>{[5, 4, 3, 2, 1].map((k) => <option key={k} value={k}>{'★'.repeat(k)}</option>)}</select>
        <select className="input sm" aria-label={t('الحالة')} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}>
          <option value="">{t('كل التقييمات')}</option><option value="reported">{t('عليها بلاغ')}</option>
          <option value="visible">{t('ظاهرة')}</option><option value="hidden">{t('مخفية')}</option></select>
      </div>
      {msg && <p className="err">{msg}</p>}
      {!page ? null : !list.length && <span className="muted small">{t('مفيش تقييمات بالشروط دي.')}</span>}
      {list.map((r) => (
        <article key={r.ticket_id} className={`review${r.hidden ? ' is-hidden' : ''}`}>
          <div className="between"><b>{t(r.name)} · <button type="button" className="link-row" style={{ width: 'auto', display: 'inline' }} onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: r.shop_id }))}>{r.shop}</button></b>
            <span className="stars-row">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= r.stars ? 'on' : ''}>★</i>)}</span></div>
          <div className="chips">
            <span className={`pill${r.verified ? ' app' : ''}`}>{r.verified ? t('حجز خلص فعلًا') : t('الحجز ما خلصش')}</span>
            {r.reports > 0 && <span className="pill busy">{t('{n} بلاغ', { n: r.reports })}</span>}
          </div>
          {r.comment && <p>{r.comment}</p>}
          {r.reply && <p className="reply"><b>{t('رد المحل:')}</b> {r.reply}</p>}
          {r.hidden && r.hidden_reason && <span className="small muted">{t('اتخفى:')} {r.hidden_reason}</span>}
          <div className="between"><span className="small muted">{day(r.at)}{r.edited_at ? t(' · اتعدّل {v0}', { v0: day(r.edited_at) }) : ''}</span>
            <span className="chips">
              <button className="btn sm ghost" onClick={() => void showTrail(r.ticket_id)}>{t('السجل')}</button>
              {r.hidden
                ? <button className="btn sm" onClick={() => void hide(r.ticket_id, false)}>{t('رجّعه')}</button>
                : <button className="btn sm ghost danger" onClick={() => { setHiding(r.ticket_id); setWhy(''); }}>{t('اخفيه (مسيء أو وهمي)')}</button>}
            </span>
          </div>
          {trail?.id === r.ticket_id && (trail.rows.length ? <ul className="small muted grid gap-1">{trail.rows.map((x) => <li key={x.at}>{day(x.at)} · {x.by || t('النظام')} · {x.hidden ? t('اخفاه') : t('رجّعه')}{x.reason ? ` · ${x.reason}` : ''}</li>)}</ul>
            : <span className="small muted">{t('محدش غيّر حالة التقييم ده.')}</span>)}
          {hiding === r.ticket_id && (
            <div className="grid gap-2">
              <input className="input" maxLength={200} placeholder={t('سبب الإخفاء (مثلاً: شتيمة، تقييم وهمي)')} aria-label={t('سبب الإخفاء (مثلاً: شتيمة، تقييم وهمي)')} value={why} onChange={(e) => setWhy(e.target.value)} />
              <div className="actions two">
                <button className="btn sm danger" disabled={why.trim().length < 3} onClick={() => void hide(r.ticket_id, true, why)}>{t('اخفيه')}</button>
                <button className="btn sm ghost" onClick={() => setHiding(null)}>{t('رجوع')}</button>
              </div>
            </div>
          )}
        </article>
      ))}
      {more && <button type="button" className="btn ghost" onClick={() => void older()}>{t('اعرض أقدم')}</button>}
    </section>
  );
}

/* ============================================================ review suggestions (three per star, Arabic + English) */
type SugRow = { stars: number; pos: number; text_ar: string; text_en: string };

export function AdminReviewSuggestions() {
  const t = useT();
  const ok = useAdmin();
  const [rows, setRows] = useState<SugRow[] | null>(null);
  const [edit, setEdit] = useState<{ stars: number; ar: string[]; en: string[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    void sb().from('review_suggestions').select('stars,pos,text_ar,text_en').order('stars').order('pos')
      .then(({ data, error }) => { if (error) setMsg(error.message); else setRows((data ?? []) as SugRow[]); });
  }, []);
  useEffect(() => { if (ok) load(); }, [ok, load]);
  if (!ok || !rows) return null;
  const save = async () => {
    if (!edit) return;
    setMsg(null);
    try { await call('admin_set_review_suggestions', { p_stars: edit.stars, p_ar: edit.ar, p_en: edit.en }); setEdit(null); load(); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="edit" size={22} />{t('اقتراحات التقييم')}</h2>
      <span className="muted small">{t('3 اقتراحات لكل نجمة، بالعربي والإنجليزي. الزبون يختار منهم واحد أو أكتر. التقييمات القديمة بتفضل بكلامها.')}</span>
      {msg && <p className="err">{msg}</p>}
      {[1, 2, 3, 4, 5].map((st) => {
        const mine = rows.filter((r) => r.stars === st);
        return edit?.stars === st ? (
          <div key={st} className="grid gap-2">
            <b>{'★'.repeat(st)}</b>
            {[0, 1, 2].map((i) => (
              <div key={i} className="actions two">
                <input className="input" maxLength={80} aria-label={t('اقتراح {v0} بالعربي', { v0: i + 1 })} value={edit.ar[i]} onChange={(e) => setEdit({ ...edit, ar: edit.ar.map((x, j) => (j === i ? e.target.value : x)) })} />
                <input className="input" dir="ltr" maxLength={80} aria-label={`Suggestion ${i + 1} in English`} value={edit.en[i]} onChange={(e) => setEdit({ ...edit, en: edit.en.map((x, j) => (j === i ? e.target.value : x)) })} />
              </div>
            ))}
            <div className="actions two"><button className="btn sm" onClick={() => void save()}>{t('احفظ')}</button><button className="btn sm ghost" onClick={() => setEdit(null)}>{t('رجوع')}</button></div>
          </div>
        ) : (
          <div key={st} className="between">
            <span><b>{'★'.repeat(st)}</b> <span className="small">{mine.map((r) => r.text_ar).join(' · ') || '—'}</span></span>
            <button className="btn sm ghost" onClick={() => setEdit({ stars: st, ar: [0, 1, 2].map((i) => mine[i]?.text_ar ?? ''), en: [0, 1, 2].map((i) => mine[i]?.text_en ?? '') })}>{t('عدّل')}</button>
          </div>
        );
      })}
    </section>
  );
}
