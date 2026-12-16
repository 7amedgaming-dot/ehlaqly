'use client';
import { useT } from '@/lib/prefs-context';
import { useCallback, useEffect, useState } from 'react';
import { Loading, softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { InvoiceView } from './Invoice';
import { fmtTime, money, n, payLabel, type Customer, type Invoice } from './pos-lib';
import { onlyPhone } from '@/lib/format';
import { askConfirm } from '@/components/Dialogs';
import { can, type ShopAccess } from '@/lib/shop-roles';

/** Tag keys shown in Arabic; anything else is the shop's own word. new / regular come from the visits. */
const TAG: Record<string, string> = { new: 'جديد', regular: 'دايم', vip: 'VIP' };
const tagName = (k: string) => TAG[k] ?? k;
type Card = { id: string; name: string; phone: string | null; notes: string; tags: string[]; visits: number };

type Detail = { id: string; name: string; phone: string | null; notes: string; created_at: string; visits: number; spent: number;
  tags: string[]; auto_tag: string | null; bookings: { done: number; no_show: number } | null;
  reviews: { stars: number; comment: string; created_at: string }[];
  top: { name: string; kind: string; n: number }[]; invoices: Invoice[];
  debt: { owed: number; invoices: { id: string; no: number; total: number; at: string }[] } };
type Row = Customer & { tags?: string[]; auto_tag?: string | null };

/** دفتر الزباين: add, search by name or phone, tags (R13.3), visit history, what they had, total spent, private notes. */
export default function Customers({ shopId, access = null }: { shopId: string; access?: ShopAccess | null }) {
  const tr = useT();
  const [q, setQ] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [list, setList] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | 'new' | 'dups' | null>(null);
  const load = useCallback(() => call<Row[]>('shop_customer_search', { p_shop: shopId, p_q: q, p_tag: tag }).then(setList).catch(softFail(setList, [])), [shopId, q, tag]);
  useEffect(() => { const t = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  if (open === 'dups') return <Duplicates shopId={shopId} onBack={() => { setOpen(null); void load(); }} />;
  if (open) return <CustomerCard shopId={shopId} id={open === 'new' ? null : open} onBack={() => { setOpen(null); void load(); }} onSaved={(id) => setOpen(id)} />;
  return (
    <div className="grid gap-3">
      <div className="between"><h2 className="desk-h"><Icon name="users" size={22} />{tr('الزباين')}</h2>
        <span className="row">{can(access, 'crm_merge') && <button className="btn sm ghost" onClick={() => setOpen('dups')}>{tr('زباين متكررين')}</button>}
          <button className="btn sm" onClick={() => setOpen('new')}><Icon name="plus" size={16} />{tr('زبون جديد')}</button></span></div>
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('دوّر بالاسم أو رقم الموبايل')} aria-label={tr('دوّر')} />
      <div className="chips" role="group" aria-label={tr('فلتر التاج')}>
        {[null, 'new', 'regular', 'vip'].map((k) => (
          <button key={k ?? 'all'} className={`chip${tag === k ? ' on' : ''}`} aria-pressed={tag === k} onClick={() => setTag(k)}>{k ? tagName(k) : tr('الكل')}</button>
        ))}
      </div>
      {!list ? <Loading /> : !list.length ? (
        <div className="empty-ico"><Icon name="users" size={40} /><span>{q || tag ? tr('مفيش زبون كده.') : tr('كل زبون بتكتب رقمه في الفاتورة بيتسجل هنا لوحده.')}</span></div>
      ) : list.map((c) => <CustomerRow key={c.id} c={c} onOpen={() => setOpen(c.id)} />)}
    </div>
  );
}

/** One row of the customer book: name, phone, tags, total spent and visits. */
export function CustomerRow({ c, onOpen, preview = false }: { c: Row; onOpen: () => void; preview?: boolean }) {
  const tr = useT();
  return (
    <button className="mg-row" onClick={onOpen} disabled={preview}>
      <span className="mg-thumb"><Icon name="user" size={20} /></span>
      <span className="mg-main"><b>{c.name || tr('زبون')}</b><span className="small muted num" dir="ltr" style={{ textAlign: 'end' }}>{c.phone ?? ''}</span>
        <Tags tags={[...(c.auto_tag ? [c.auto_tag] : []), ...(c.tags ?? [])]} /></span>
      <span className="mg-end"><b className="num">{money(c.spent ?? 0)}</b><span className="small muted">{n(c.visits ?? 0)} {tr('زيارة')}</span></span>
    </button>
  );
}

function Tags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return <span className="row flex-wrap" style={{ gap: 4 }}>{tags.map((t) => <span key={t} className={`pill${t === 'vip' ? ' warn' : ''}`}>{tagName(t)}</span>)}</span>;
}

/** The customer's tags: VIP on / off, and the shop's own words. */
function TagEditor({ id, tags, onSaved }: { id: string; tags: string[]; onSaved: () => void }) {
  const t = useT();
  const tr = useT();
  const [word, setWord] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = async (next: string[]) => {
    setErr(null);
    try { await call('shop_customer_tags_set', { p_customer: id, p_tags: next }); setWord(''); onSaved(); } catch (e) { setErr((e as Error).message); }
  };
  const vip = tags.includes('vip');
  return (
    <div className="grid gap-2">
      <div className="row flex-wrap">
        <button className={`chip${vip ? ' on' : ''}`} aria-pressed={vip} onClick={() => void save(vip ? tags.filter((t) => t !== 'vip') : [...tags, 'vip'])}>VIP</button>
        {tags.filter((t) => t !== 'vip').map((t) => <button key={t} className="chip on" onClick={() => void save(tags.filter((x) => x !== t))} aria-label={tr('شيل {t}', { t })}>{t} ✕</button>)}
      </div>
      <div className="row"><input className="input" maxLength={20} value={word} onChange={(e) => setWord(e.target.value)} placeholder={t('تاج من عندك (مثلاً: بيحب الهدوء)')} aria-label={t('تاج من عندك (مثلاً: بيحب الهدوء)')} />
        <button className="btn sm" style={{ flex: 'none' }} disabled={word.trim().length < 2} onClick={() => void save([...tags, word])}><Icon name="plus" size={16} />{t('ضيف')}</button></div>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}

/** The owner merges two cards of the same person: pick, see the result, confirm (R13.3). */
function Duplicates({ shopId, onBack }: { shopId: string; onBack: () => void }) {
  const t = useT();
  const [groups, setGroups] = useState<{ name: string; cards: Card[] }[] | null>(null);
  const [pv, setPv] = useState<{ keep: Card; drop: Card; result: { name: string; phone: string | null; notes: string; tags: string[] }; invoices_moving: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => call<{ name: string; cards: Card[] }[]>('shop_customer_duplicates', { p_shop: shopId }).then(setGroups).catch((e) => { setGroups([]); setMsg({ ok: false, t: (e as Error).message }); }), [shopId]);
  useEffect(() => { void load(); }, [load]);
  const preview = async (keep: Card, drop: Card) => {
    setMsg(null);
    try { setPv(await call('shop_customer_merge_preview', { p_keep: keep.id, p_drop: drop.id })); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const merge = async () => {
    if (!pv || !(await askConfirm(t('هيفضل كارت واحد بكل الزيارات، والكارت التاني هيتشال. متأكد؟'), { ok: t('ادمج') }))) return;
    try { await call('shop_customer_merge', { p_keep: pv.keep.id, p_drop: pv.drop.id, p_confirm: true }); setPv(null); setMsg({ ok: true, t: t('اتدمجوا.') }); void load(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <div className="grid gap-3">
      <button className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={pv ? () => setPv(null) : onBack}><Icon name="arrowBack" size={16} />{pv ? t('رجوع') : t('الزباين')}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      {pv ? (
        <section className="card grid gap-2">
          <b>{t('شكل الكارت بعد الدمج')}</b>
          <div className="between"><span>{t('الاسم')}</span><b>{pv.result.name || t('زبون')}</b></div>
          <div className="between"><span>{t('الموبايل')}</span><b className="num" dir="ltr">{pv.result.phone ?? '—'}</b></div>
          {pv.result.notes && <p className="note"><span style={{ whiteSpace: 'pre-wrap' }}>{pv.result.notes}</span></p>}
          <Tags tags={pv.result.tags} />
          <span className="small muted">{n(pv.invoices_moving)} {t('فاتورة هتتنقل للكارت ده. سجل العمليات بيحتفظ بالكارتين زي ما كانوا.')}</span>
          <button className="btn" onClick={() => void merge()}>{t('ادمج')}</button>
        </section>
      ) : !groups ? <Loading /> : !groups.length ? <div className="empty">{t('مفيش زباين متكررين بنفس الاسم.')}</div> : groups.map((g) => (
        <section key={g.name} className="card grid gap-2">
          <b>{t(g.name)}</b>
          {g.cards.map((c, i) => (
            <div key={c.id} className="between">
              <span className="small"><span className="num" dir="ltr">{c.phone ?? t('من غير رقم')}</span> · {n(c.visits)} {t('زيارة')}</span>
              {i > 0 && <button className="btn sm ghost" onClick={() => void preview(g.cards[0], c)}>{t('ادمجه في الأول')}</button>}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function CustomerCard({ shopId, id, onBack, onSaved }: { shopId: string; id: string | null; onBack: () => void; onSaved: (id: string) => void }) {
  const t = useT();
  const tr = useT();
  const [d, setD] = useState<Detail | null>(null);
  const [f, setF] = useState({ name: '', phone: '', notes: '' });
  const [edit, setEdit] = useState(!id);
  const [inv, setInv] = useState<Invoice | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    if (!id) return;
    const x = await call<Detail>('shop_customer_get', { p_customer: id });
    setD(x); setF({ name: x.name, phone: x.phone ?? '', notes: x.notes });
  }, [id]);
  useEffect(() => { void load().catch((e) => setMsg({ ok: false, t: (e as Error).message })); }, [load]);
  const save = async () => {
    setMsg(null);
    try {
      const c = await call<{ id: string }>('shop_customer_save', { p_shop: shopId, p_id: id, p_name: f.name, p_phone: f.phone || null, p_notes: f.notes });
      setEdit(false); setMsg({ ok: true, t: t('اتحفظ.') });
      if (!id) onSaved(c.id); else void load();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  if (inv) return <InvoiceView r={{ ...inv }} closeLabel={t('رجوع للزبون')} onClose={() => { setInv(null); void load(); }} />;
  return (
    <div className="grid gap-3">
      <button className="btn ghost sm" style={{ justifySelf: 'start' }} onClick={onBack}><Icon name="arrowBack" size={16} />{t('الزباين')}</button>
      {edit ? (
        <section className="card grid gap-3">
          <b>{id ? t('عدّل بيانات الزبون') : t('زبون جديد')}</b>
          <input className="input" placeholder={t('الاسم')} aria-label={t('الاسم')} maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input className="input num" dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" aria-label="01xxxxxxxxx" value={f.phone} onChange={(e) => setF({ ...f, phone: onlyPhone(e.target.value, 16) })} />
          <label className="field"><span className="small muted">{t('ملاحظات خاصة (محدش يشوفها غير المحل)')}</span>
            <textarea className="input" rows={3} maxLength={500} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder={t('مثلاً: بيحب الدقن قصيرة، حساس من الصبغة')} /></label>
          {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
          <div className="actions two"><button className="btn" onClick={save}>{t('احفظ')}</button><button className="btn ghost" onClick={() => (id ? setEdit(false) : onBack())}>{t('رجوع')}</button></div>
        </section>
      ) : d && (
        <>
          <section className="card grid gap-2">
            <div className="between"><h2 className="h3">{d.name || t('زبون')}</h2><button className="btn sm ghost" onClick={() => setEdit(true)}><Icon name="edit" size={16} />{t('عدّل')}</button></div>
            {d.phone && <div className="row"><a className="btn sm ghost" href={`tel:${d.phone}`}><Icon name="phone" size={16} /><span className="num" dir="ltr">{d.phone}</span></a></div>}
            {d.notes && <p className="note"><Icon name="edit" size={16} /><span>{d.notes}</span></p>}
            <Tags tags={d.auto_tag ? [d.auto_tag] : []} />
            <TagEditor id={d.id} tags={d.tags ?? []} onSaved={() => void load()} />
            {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
          </section>
          <div className="kpi-row">
            <div className="kpi"><Icon name="ticket" size={20} /><b className="num">{n(d.visits)}</b><span>{t('زيارة')}</span></div>
            <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(d.spent)}</b><span>{t('جنيه صرفهم')}</span></div>
          </div>
          {d.debt?.owed > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="clock" size={20} />{t('عليه {v0} آجل', { v0: money(d.debt.owed) })}</h2>
              {d.debt.invoices.map((x) => {
                const r = d.invoices.find((i) => i.id === x.id);
                return (
                  <button key={x.id} className="qitem receipt-row" disabled={!r} onClick={() => r && setInv(r)}>
                    <span className="qno num">#{x.no}</span>
                    <div className="qmain"><b>{fmtTime(x.at)}</b></div>
                    <b className="num">{money(x.total)}</b>
                  </button>
                );
              })}
              <p className="small muted">{t('التحصيل من «الفواتير» ← «الآجل».')}</p>
            </section>
          )}
          {d.bookings && (d.bookings.done > 0 || d.bookings.no_show > 0) && (
            <div className="kpi-row">
              <div className="kpi"><Icon name="calendar" size={20} /><b className="num">{n(d.bookings.done)}</b><span>{t('حجز على احلقلي')}</span></div>
              <div className="kpi"><Icon name="alert" size={20} /><b className="num">{n(d.bookings.no_show)}</b><span>{t('مجاش')}</span></div>
            </div>
          )}
          {d.reviews?.length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="star" size={20} />{t('تقييماته')}</h2>
              {d.reviews.map((r) => <div key={r.created_at} className="between"><span className="small">{r.comment || '—'}</span><b className="num">{'★'.repeat(r.stars)}</b></div>)}
            </section>
          )}
          {d.top.length > 0 && (
            <section className="card grid gap-2">
              <h2 className="desk-h"><Icon name="star" size={20} />{t('بياخد إيه')}</h2>
              {d.top.map((t) => <div key={t.name + t.kind} className="between"><span>{tr(t.name)}</span><b className="num">{n(t.n)} {tr('مرة')}</b></div>)}
            </section>
          )}
          <h2 className="desk-h"><Icon name="receipt" size={20} />{t('الزيارات')}</h2>
          {!d.invoices.length ? <div className="empty">{t('لسه مفيش فواتير للزبون ده.')}</div> : d.invoices.map((r) => (
            <button key={r.id} className={`qitem receipt-row${r.voided_at ? ' voided' : ''}`} onClick={() => setInv(r)}>
              <span className="qno num">#{r.no}</span>
              <div className="qmain"><b>{fmtTime(r.created_at)}</b>{r.items.map((i) => i.name).join(' + ')} · {payLabel(r.pay_method)}</div>
              <b className="num">{r.voided_at ? t('ملغية') : money(r.total)}</b>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
