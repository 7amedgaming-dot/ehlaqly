'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import AdminTransferReceipt from '@/components/AdminTransferReceipt';
import AdminReviewShop from '@/components/AdminReviewShop';
import { call, sb, sbAvailable, whoami } from '@/lib/sb';

const n = (x: number | null | undefined) => (x ?? 0).toLocaleString('ar-EG');
const day = (iso: string) => new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });

/** Renders children only for the real admin account. */
function useAdmin() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { if (!sbAvailable) { setOk(false); return; } void whoami().then((me) => setOk(!!me?.is_admin)).catch(() => setOk(false)); }, []);
  return ok;
}

/* ============================================================ numbers */
type Stats = {
  days: number; shops: number; shops_live: number; shops_pending: number; shops_trial: number; shops_paying: number; shops_new: number;
  customers: number; customers_new: number; bookings: number; accepted: number; rejected: number; finished: number; no_shows: number;
  home_requests: number; revenue_month_egp: number; revenue_period_egp: number; payments_waiting: number;
  by_day: { day: string; bookings: number; finished: number }[]; by_area: { area: string; n: number }[];
};
export function AdminStats() {
  const ok = useAdmin();
  const [days, setDays] = useState(14);
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => { if (ok) void call<Stats>('admin_stats', { p_days: days }).then(setS).catch(() => {}); }, [ok, days]);
  if (!ok) return null;
  if (!s) return <div className="empty">بنحسب الأرقام...</div>;
  const acceptRate = s.bookings ? Math.round((s.accepted / s.bookings) * 100) : 0;
  const noShowRate = s.finished + s.no_shows ? Math.round((s.no_shows / (s.finished + s.no_shows)) * 100) : 0;
  const max = Math.max(1, ...s.by_day.map((d) => d.bookings));
  return (
    <section className="grid gap-3">
      <div className="between">
        <h2 className="h3 row"><Icon name="chart" size={22} />الأرقام</h2>
        <div className="range-seg" style={{ gridTemplateColumns: 'repeat(3, auto)' }}>
          {[7, 14, 30].map((d) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{n(d)} يوم</button>)}
        </div>
      </div>
      <div className="kpi-grid">
        <div className="kpi"><Icon name="store" size={22} /><b className="num">{n(s.shops_live)}</b><span>محل ظاهر للزباين (من {n(s.shops)})</span></div>
        <div className={`kpi${s.shops_pending ? ' warn' : ''}`}><Icon name="clock" size={22} /><b className="num">{n(s.shops_pending)}</b><span>محل مستني التفعيل</span></div>
        <div className="kpi"><Icon name="gift" size={22} /><b className="num">{n(s.shops_trial)}</b><span>في الشهر المجاني</span></div>
        <div className="kpi"><Icon name="wallet" size={22} /><b className="num">{n(s.shops_paying)}</b><span>محل دافع</span></div>
        <div className="kpi"><Icon name="cash" size={22} /><b className="num">{n(s.revenue_month_egp)}</b><span>جنيه اشتراكات الشهر ده</span></div>
        <div className={`kpi${s.payments_waiting ? ' warn' : ''}`}><Icon name="bell" size={22} /><b className="num">{n(s.payments_waiting)}</b><span>دفعة مستنية تأكيد</span></div>
        <div className="kpi"><Icon name="users" size={22} /><b className="num">{n(s.customers)}</b><span>زبون (+{n(s.customers_new)} جديد)</span></div>
        <div className="kpi"><Icon name="ticket" size={22} /><b className="num">{n(s.bookings)}</b><span>طلب حجز · اتقبل {n(acceptRate)}%</span></div>
        <div className="kpi"><Icon name="check" size={22} /><b className="num">{n(s.finished)}</b><span>حلاقة خلصت</span></div>
        <div className={`kpi${noShowRate > 15 ? ' warn' : ''}`}><Icon name="alert" size={22} /><b className="num">{n(noShowRate)}%</b><span>نسبة الغياب</span></div>
        <div className="kpi"><Icon name="plus" size={22} /><b className="num">{n(s.shops_new)}</b><span>محل جديد</span></div>
      </div>
      {s.by_day.length > 0 && (
        <section className="card grid gap-2">
          <b>الحجوزات كل يوم</b>
          <div className="day-bars">
            {s.by_day.map((d) => (
              <div key={d.day} className="day-bar" title={`${d.bookings} طلب · ${d.finished} خلص`}>
                <span className="num small">{n(d.bookings)}</span>
                <i style={{ height: `${Math.max(6, (d.bookings / max) * 100)}%` }} />
                <span className="small muted num">{day(d.day + 'T12:00:00')}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {s.by_area.length > 0 && (
        <section className="card grid gap-2">
          <b>المحلات حسب المنطقة</b>
          {s.by_area.map((a) => <div key={a.area} className="between"><span>{a.area}</span><b className="num">{n(a.n)}</b></div>)}
        </section>
      )}
    </section>
  );
}

/* ============================================================ all shops */
type Shop = { id: string; name: string; slug: string; area: string; is_verified: boolean; everywhere: boolean; badge: boolean; is_open: boolean;
  state: string; plan: string | null; owner: string | null; phone: string | null; created_at: string; deleted_at: string | null; rating_avg: number; rating_count: number; bookings_30d: number;
  used?: number; limit?: number | null; usage_pct?: number | null; featured_until?: string | null };
const STATE: Record<string, string> = { trial: 'شهر مجاني', active: 'دافع', grace: 'مهلة', ended: 'منتهي', none: 'من غير اشتراك' };
export function AdminShops() {
  const ok = useAdmin();
  const [q, setQ] = useState('');
  const [hot, setHot] = useState(false);
  const [list, setList] = useState<Shop[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => call<Shop[]>('admin_shops', { p_q: q }).then(setList).catch((e) => setMsg((e as Error).message)), [q]);
  useEffect(() => { if (!ok) return; const t = setTimeout(load, 300); return () => clearTimeout(t); }, [ok, load]);
  if (!ok) return null;
  const run = async (fn: string, args: Record<string, unknown>) => { try { await call(fn, args); await load(); } catch (e) { setMsg((e as Error).message); } };
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="store" size={22} />كل المحلات</h2>
      <input className="input" placeholder="دوّر بالاسم أو المنطقة أو رقم صاحب المحل" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips"><button className={`chip${hot ? ' on' : ''}`} onClick={() => setHot(!hot)}><Icon name="alert" size={14} />استهلكوا 70% أو أكتر ({n((list ?? []).filter((s) => (s.usage_pct ?? 0) >= 70 && !s.deleted_at).length)})</button></div>
      {msg && <p className="err">{msg}</p>}
      {!list ? <div className="empty">بنحمّل...</div> : !list.length ? <span className="muted small">مفيش نتايج.</span> : list.filter((s) => !hot || ((s.usage_pct ?? 0) >= 70 && !s.deleted_at)).map((s) => (
        <div key={s.id} className="admin-shop">
          <div className="between">
            <b className="row">{s.name}{s.badge && <span className="pill app"><Icon name="shield" size={13} />موثّق</span>}</b>
            {s.deleted_at ? <span className="pill busy">اتمسح {day(s.deleted_at)}</span>
              : <span className={`pill ${s.state === 'active' ? 'ok' : s.state === 'trial' ? 'app' : 'warn'}`}>{STATE[s.state] ?? s.state}{s.plan ? ` · ${s.plan}` : ''}</span>}
          </div>
          <span className="small muted">{s.area || '—'} · {s.owner ?? '—'} {s.phone && <a className="num underline" dir="ltr" href={`tel:${s.phone}`}>{s.phone}</a>}</span>
          <span className="small">★ {Number(s.rating_avg).toFixed(1)} ({n(s.rating_count)}) · {n(s.bookings_30d)} حجز آخر 30 يوم · من {day(s.created_at)}</span>
          {!s.deleted_at && s.used != null && (
            <span className="row small">الشهر ده: <b className="num">{n(s.used)}</b>{s.limit ? <> من <span className="num">{n(s.limit)}</span></> : ' · من غير حد'}
              {s.usage_pct != null && <span className={`pill ${s.usage_pct >= 100 ? 'busy' : s.usage_pct >= 70 ? 'warn' : 'ok'}`}>{n(s.usage_pct)}%</span>}</span>
          )}
          {!s.deleted_at && <div className="chips">
            <button className={`chip${s.is_verified ? ' on' : ''}`} onClick={() => run('admin_set_verified', { p_shop: s.id, p_verified: !s.is_verified })}>{s.is_verified ? 'ظاهر للزباين' : 'مخفي · فعّله'}</button>
            <button className={`chip${s.badge ? ' on' : ''}`} onClick={() => run('admin_set_badge', { p_shop: s.id, p_on: !s.badge })}><Icon name="shield" size={14} />{s.badge ? 'موثّق' : 'علّمه موثّق'}</button>
            <button className={`chip${s.featured_until ? ' on' : ''}`} onClick={() => run('admin_set_featured', { p_shop: s.id, p_days: s.featured_until ? 0 : 30 })}>
              <Icon name="star" size={14} />{s.featured_until ? `مميّز لحد ${day(s.featured_until)}` : 'ميّزه 30 يوم'}</button>
            <button className={`chip${s.everywhere ? ' on' : ''}`} onClick={() => run('admin_set_everywhere', { p_shop: s.id, p_on: !s.everywhere })}>{s.everywhere ? 'ظاهر في كل مصر (تجربة)' : 'عادي'}</button>
            {s.is_verified && <AdminReviewShop shop={s.id} onDone={() => void load()} onError={setMsg} />}
            {s.is_verified && <Link className="chip" href={`/s/${s.slug}`} target="_blank"><Icon name="external" size={14} />صفحته</Link>}
          </div>}
        </div>
      ))}
      <span className="muted small">«موثّق» = فريق احلقلي زار المحل أو كلّمه واتأكد منه، والعلامة بتظهر للزباين. «مميّز» = علامة «مميّز من احلقلي» للزباين لحد التاريخ، والترتيب يفضل بالأقرب.</span>
    </section>
  );
}

/* ============================================================ deleting a barber's or shop owner's account */
type OwnedShop = { id: string; name: string; is_verified: boolean; live_bookings: number; team: number; pending_invoices: number; paid_invoices: number; receipts: number };
type DeletionRequest = { id: string; name: string; phone: string | null; requested_at: string };
type Account = { id: string; name: string; phone: string | null; role: string; created_at: string; owns: OwnedShop[]; works_at: string[] };
type Deleted = { already: boolean; bookings_cancelled?: number; invoices_voided?: number; team_unlinked?: number; chairs_unlinked?: number; photosLeft?: boolean };

/**
 * Barbers and shop owners can't delete their own account; they ask, and the team deletes it here. The database
 * closes their shops (bookings cancelled and customers told, unpaid plan invoice voided, records kept) and the
 * server disables the login (/api/admin/delete-account).
 */
export function AdminAccounts() {
  const ok = useAdmin();
  const [q, setQ] = useState('');
  const [list, setList] = useState<Account[] | null>(null);
  const [requests, setRequests] = useState<DeletionRequest[]>([]);
  const loadRequests = useCallback(() => call<DeletionRequest[]>('admin_deletion_requests').then(setRequests)
    .catch((e) => setMsg({ ok: false, text: (e as Error).message })), []);
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    if (q.trim().length < 2) { setList(null); return Promise.resolve(); }
    return call<Account[]>('admin_accounts', { p_q: q }).then(setList).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [q]);
  useEffect(() => { if (!ok) return; const t = setTimeout(load, 300); return () => clearTimeout(t); }, [ok, load]);
  useEffect(() => { if (ok) void loadRequests(); }, [ok, loadRequests]);
  if (!ok) return null;

  const erase = async (a: Account) => {
    setBusy(true); setMsg(null);
    try {
      const { data } = await sb().auth.getSession();
      if (!data.session) throw new Error('سجّل دخول تاني الأول.');
      const r = await fetch('/api/admin/delete-account', {
        method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: a.id }),
      });
      const j = (await r.json().catch(() => ({}))) as Deleted & { error?: string };
      if (!r.ok) throw new Error(j.error || 'مقدرناش نمسح الحساب. جرّب تاني.');
      const parts = j.already ? ['الحساب كان اتمسح قبل كده، والدخول اتقفل.'] : [
        `اتمسح حساب ${a.name}.`,
        j.bookings_cancelled ? `اتلغى ${n(j.bookings_cancelled)} حجز واتبلغ أصحابها.` : '',
        j.invoices_voided ? `اتلغت ${n(j.invoices_voided)} فاتورة اشتراك ما اتدفعتش.` : '',
        j.team_unlinked ? `اتفصل ${n(j.team_unlinked)} حلاق عن المحل واتبلغوا.` : '',
        j.chairs_unlinked ? `اتفصل عن ${n(j.chairs_unlinked)} كرسي في محلات تانية، وأصحابها اتبلغوا.` : '',
        j.photosLeft ? 'صور المحل ما اتمسحتش من التخزين (المحل مخفي، فمحدش هيشوفها). بلّغ المطوّر يمسحها.' : '',
      ];
      setMsg({ ok: true, text: parts.filter(Boolean).join(' ') });
      setAsk(null);
      await Promise.all([load(), loadRequests()]);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="users" size={22} />مسح حساب حلاق أو صاحب محل</h2>
      {requests.length > 0 && <section className="grid gap-2" aria-label="طلبات مسح الحساب">
        <b>طلبات مسح الحساب</b>
        {requests.map((request) => <div className="between" key={request.id}>
          <span>{request.name || request.phone || 'حلاق'} · {day(request.requested_at)}</span>
          <button type="button" className="btn sm ghost" onClick={() => setQ(request.id)}>افتح الحساب</button>
        </div>)}
      </section>}
      <input className="input" placeholder="اسم الحلاق أو رقمه" value={q} onChange={(e) => setQ(e.target.value)} />
      {msg && <p className={`note ${msg.ok ? 'ok' : 'warn'}`} role="status"><span>{msg.text}</span></p>}
      {list === null ? null : !list.length ? <span className="muted small">مفيش حلاق بالاسم أو الرقم ده.</span> : list.map((a) => (
        <div key={a.id} className="admin-shop">
          <div className="between">
            <b>{a.name || '—'}</b>
            <span className={`pill ${a.owns.length ? 'app' : 'off'}`}>{a.owns.length ? 'صاحب محل' : 'حلاق'}</span>
          </div>
          <span className="small muted">
            {a.phone ? <a className="num underline" dir="ltr" href={`tel:${a.phone}`}>{a.phone}</a> : 'من غير رقم'} · من {day(a.created_at)}
          </span>
          {a.owns.map((s) => (
            <span key={s.id} className="small row"><Icon name="store" size={14} />
              {s.name}{s.is_verified ? '' : ' (مش مفعّل)'} · {n(s.live_bookings)} حجز شغال · {n(s.team)} حلاق معاه · {n(s.pending_invoices)} فاتورة اشتراك مستنية · {n(s.receipts)} فاتورة كاشير
            </span>
          ))}
          {a.works_at.length > 0 && <span className="small row"><Icon name="chair" size={14} />بيشتغل في: {a.works_at.join('، ')}</span>}
          {ask === a.id ? (
            <div className="note busy" style={{ display: 'grid', gap: 10 }}>
              <span>متأكد إنك عايز تمسح حساب <b>{a.name}</b>؟ مينفعش يرجع.</span>
              <ul className="small" style={{ margin: 0, paddingInlineStart: 18, display: 'grid', gap: 4 }}>
                {a.owns.length > 0 && <>
                  <li>{a.owns.length > 1 ? `المحلات (${n(a.owns.length)})` : 'المحل'} هيتقفل ويختفي من احلقلي للأبد.</li>
                  <li>الحجوزات الشغالة هتتلغي، وكل زبون هيوصله إشعار.</li>
                  <li>فاتورة الاشتراك اللي ما اتدفعتش هتتلغي. المدفوع وفواتير الكاشير بيفضلوا في السجل.</li>
                  <li>الحلاقين اللي معاه هيتفصلوا عن المحل (حساباتهم بتفضل) ويتبلغوا.</li>
                </>}
                {a.works_at.length > 0 && <li>هيتفصل عن كرسيه في المحلات التانية، وأصحابها هيتبلغوا.</li>}
                <li>اسمه ورقمه وبياناته بتتمسح، والدخول بيتقفل. الرقم يقدر يعمل حساب جديد بعد كده.</li>
              </ul>
              <div className="actions two">
                <button className="btn danger" disabled={busy} onClick={() => erase(a)}>{busy ? 'بنمسح...' : 'أيوه، امسح الحساب'}</button>
                <button className="btn ghost" disabled={busy} onClick={() => setAsk(null)}>لا، رجوع</button>
              </div>
            </div>
          ) : (
            <div className="chips">
              <button className="btn sm ghost danger" onClick={() => { setAsk(a.id); setMsg(null); }}><Icon name="trash" size={14} />امسح الحساب</button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

/* ============================================================ reviews */
type Rev = { ticket_id: string; shop: string; stars: number; comment: string; reply: string | null; hidden: boolean; hidden_reason?: string | null; at: string; edited_at?: string | null; name: string };
export function AdminReviews() {
  const ok = useAdmin();
  const [list, setList] = useState<Rev[] | null>(null);
  const [hiding, setHiding] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => call<Rev[]>('admin_reviews', { p_limit: 50 }).then(setList).catch(() => setList([])), []);
  useEffect(() => { if (ok) void load(); }, [ok, load]);
  if (!ok || !list) return null;
  const hide = async (ticket: string, hidden: boolean, reason?: string) => {
    setMsg(null);
    try { await call('admin_review_hide', { p_ticket: ticket, p_hidden: hidden, p_reason: reason ?? null }); setHiding(null); setWhy(''); await load(); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="h3 row"><Icon name="star" size={22} />التقييمات ({n(list.length)})</h2>
      {!list.length && <span className="muted small">لسه مفيش تقييمات.</span>}
      {msg && <p className="err">{msg}</p>}
      {list.map((r) => (
        <article key={r.ticket_id} className={`review${r.hidden ? ' is-hidden' : ''}`}>
          <div className="between"><b>{r.name} · {r.shop}</b><span className="stars-row">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= r.stars ? 'on' : ''}>★</i>)}</span></div>
          {r.comment && <p>{r.comment}</p>}
          {r.reply && <p className="reply"><b>رد المحل:</b> {r.reply}</p>}
          {r.hidden && r.hidden_reason && <span className="small muted">اتخفى: {r.hidden_reason}</span>}
          <div className="between"><span className="small muted">{day(r.at)}{r.edited_at ? ` · اتعدّل ${day(r.edited_at)}` : ''}</span>
            {r.hidden
              ? <button className="btn sm" onClick={() => void hide(r.ticket_id, false)}>رجّعه</button>
              : <button className="btn sm ghost danger" onClick={() => { setHiding(r.ticket_id); setWhy(''); }}>اخفيه (مسيء أو وهمي)</button>}
          </div>
          {hiding === r.ticket_id && (
            <div className="grid gap-2">
              <input className="input" maxLength={200} placeholder="سبب الإخفاء (مثلاً: شتيمة، تقييم وهمي)" value={why} onChange={(e) => setWhy(e.target.value)} />
              <div className="actions two">
                <button className="btn sm danger" disabled={why.trim().length < 3} onClick={() => void hide(r.ticket_id, true, why)}>اخفيه</button>
                <button className="btn sm ghost" onClick={() => setHiding(null)}>رجوع</button>
              </div>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}

/* ============================================================ review suggestions (three per star, Arabic + English) */
type SugRow = { stars: number; pos: number; text_ar: string; text_en: string };
export function AdminReviewSuggestions() {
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
      <h2 className="h3 row"><Icon name="edit" size={22} />اقتراحات التقييم</h2>
      <span className="muted small">3 اقتراحات لكل نجمة، بالعربي والإنجليزي. الزبون يختار منهم واحد أو أكتر. التقييمات القديمة بتفضل بكلامها.</span>
      {msg && <p className="err">{msg}</p>}
      {[1, 2, 3, 4, 5].map((st) => {
        const mine = rows.filter((r) => r.stars === st);
        return edit?.stars === st ? (
          <div key={st} className="grid gap-2">
            <b>{'★'.repeat(st)}</b>
            {[0, 1, 2].map((i) => (
              <div key={i} className="actions two">
                <input className="input" maxLength={80} aria-label={`اقتراح ${i + 1} بالعربي`} value={edit.ar[i]} onChange={(e) => setEdit({ ...edit, ar: edit.ar.map((x, j) => (j === i ? e.target.value : x)) })} />
                <input className="input" dir="ltr" maxLength={80} aria-label={`Suggestion ${i + 1} in English`} value={edit.en[i]} onChange={(e) => setEdit({ ...edit, en: edit.en.map((x, j) => (j === i ? e.target.value : x)) })} />
              </div>
            ))}
            <div className="actions two"><button className="btn sm" onClick={() => void save()}>احفظ</button><button className="btn sm ghost" onClick={() => setEdit(null)}>رجوع</button></div>
          </div>
        ) : (
          <div key={st} className="between">
            <span><b>{'★'.repeat(st)}</b> <span className="small">{mine.map((r) => r.text_ar).join(' · ') || '—'}</span></span>
            <button className="btn sm ghost" onClick={() => setEdit({ stars: st, ar: [0, 1, 2].map((i) => mine[i]?.text_ar ?? ''), en: [0, 1, 2].map((i) => mine[i]?.text_en ?? '') })}>عدّل</button>
          </div>
        );
      })}
    </section>
  );
}

/* ============================================================ payment history */
type Pay = { id: string; shop: string; plan: string; cycle: string; egp: number; method: string; status: string; payer: string | null; ref: string | null; reason: string | null; at: string; has_receipt: boolean };
export function AdminPaymentHistory() {
  const ok = useAdmin();
  const [list, setList] = useState<Pay[] | null>(null);
  useEffect(() => { if (ok) void call<Pay[]>('admin_payment_history', { p_limit: 50 }).then(setList).catch(() => setList([])); }, [ok]);
  if (!ok || !list) return null;
  return (
    <section className="card grid gap-2">
      <h2 className="h3 row"><Icon name="receipt" size={22} />سجل المدفوعات</h2>
      {!list.length && <span className="muted small">لسه مفيش مدفوعات.</span>}
      {list.map((p) => (
        <div key={p.id} className="qitem">
          <span className={`pill ${p.status === 'paid' ? 'ok' : 'busy'}`}>{p.status === 'paid' ? 'اتأكد' : 'اترفض'}</span>
          <div className="qmain"><b>{p.shop} · {n(p.egp)} ج</b>{p.plan} · {p.cycle === 'year' ? 'سنة' : 'شهر'} · {p.method === 'instapay' ? 'إنستاباي' : 'فودافون كاش'}{p.payer ? ` · من ${p.payer}` : ''}{p.reason ? ` · ${p.reason}` : ''}{p.has_receipt && <AdminTransferReceipt invoice={p.id} />}</div>
          <span className="small muted">{day(p.at)}</span>
        </div>
      ))}
    </section>
  );
}
