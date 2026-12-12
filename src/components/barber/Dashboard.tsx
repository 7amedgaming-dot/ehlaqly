'use client';
import { uiLocale } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { useLive } from '@/lib/live';
import { svcList } from '@/lib/catalog';
import { useT } from '@/lib/prefs-context';
import type { Sales } from './SalesReport';
import { cairoDay, money, n, type Prefill } from './pos-lib';
import { HOME_CARDS, HOME_RANGES, customOk, homeDelta, homeSpan, moveCard, orderCards, type HomeNumbers, type HomeRange } from './home-lib';
import DeskBooking from './DeskBooking';
import styles from './SmartHome.module.css';
import { chairPresentation, nextHomeAppointment, type HomeChair } from './smart-home-lib';
import SimpleStats from './SimpleStats';

type Dash = {
  day: string; sales: Sales; bookings: number; served: number; waiting: number; requests: number; free_slots: number; next_free: string | null;
  upcoming: { id: string; name: string; at: string; scheduled: boolean; status: string; no: number; services: string[]; price: number }[];
  low_stock: { id: string; name: string; stock: number; kind: string }[];
};
export type Go = 'pos' | 'requests' | 'queue' | 'report' | 'invoices' | 'customers' | 'services' | 'products' | 'drinks' | 'shop' | 'custom' | 'accounts';
export type DeskTile = { key: string; label: string; icon: string; open: () => void };
const hm = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/** الرئيسية: today in numbers, what is next, and one tap to every section. */
export default function Dashboard({ shopId, simple, onGo, onBill, show = () => true, chain = false, owner = false, onExpense, hide, onHide, order = null, onOrder = () => {}, shortcuts, chairs = null }: {
  shopId: string; simple: boolean; onGo: (t: Go) => void; onBill: (p: Prefill) => void; show?: (k: Go) => boolean; chain?: boolean;
  owner?: boolean; onExpense?: () => void; hide: string[] | null; onHide: (h: string[]) => void;
  order?: string[] | null; onOrder?: (o: string[]) => void;
  shortcuts: DeskTile[];
  chairs?: HomeChair[] | null;
}) {
  const tr = useT();
  const t = useT();
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [booking, setBooking] = useState<false | 'now' | 'later'>(false);   // «إضافة زبون» / «حجز جديد» (R7.4)
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(() => call<Dash>('shop_dashboard', { p_shop: shopId }).then((x) => { setD(x); setErr(null); }).catch((e) => setErr((e as Error).message)), [shopId]);
  useLive(load, [{ table: 'tickets', filter: `shop_id=eq.${shopId}` }], 60000);

  const all: { k: Go; label: string; icon: string }[] = [
    { k: 'pos', label: t('بيع'), icon: 'receipt' },
    { k: 'requests', label: t('الطلبات'), icon: 'bell' },
    { k: 'queue', label: t('الدور والكراسي'), icon: 'chair' },
    { k: 'invoices', label: t('الفواتير'), icon: 'ticket' },
    { k: 'customers', label: t('الزباين'), icon: 'users' },
    { k: 'accounts', label: t('الحسابات'), icon: 'wallet' },
    { k: 'report', label: t('التقارير'), icon: 'chart' },
    { k: 'services', label: t('الخدمات'), icon: 'scissors' },
    { k: 'products', label: t('المنتجات'), icon: 'store' },
    { k: 'drinks', label: t('المشروبات'), icon: 'drop' },
    ...(chain ? [{ k: 'custom' as Go, label: t('تخصيص'), icon: 'sliders' }] : []),
  ];
  const tiles = all.filter((t) => show(t.k));
  const s = d?.sales;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(id); }, []);
  const upcoming = (d?.upcoming ?? []).filter(item => show(simple || item.status === 'booked' ? 'requests' : 'queue'));
  const hasTimeline = show('requests') || show('queue');
  const next = show('requests') ? nextHomeAppointment(upcoming, now) : undefined;
  const metrics: { key: string; icon: string; value: number | undefined; label: string; target?: Go; urgent?: boolean }[] = [
    ...(show('requests') ? [{ key: 'bookings', icon: 'calendar', value: d?.bookings, label: 'حجز النهارده', target: 'requests' as Go }, { key: 'requests', icon: 'bell', value: d?.requests, label: 'طلب مستني ردك', target: 'requests' as Go, urgent: (d?.requests ?? 0) > 0 }] : []),
    ...(show('queue') ? [{ key: 'waiting', icon: 'users', value: d?.waiting, label: 'في الدور', target: 'queue' as Go }, { key: 'free', icon: 'chair', value: chairs?.filter(c => c.status === 'free').length, label: 'كرسي فاضي', target: 'queue' as Go }] : []),
    ...(hasTimeline ? [{ key: 'slots', icon: 'clock', value: d?.free_slots, label: d?.next_free ? t('مكان فاضي · أقربهم {v0}', { v0: hm(d.next_free) }) : t('مكان فاضي النهارده') }] : []),
    { key: 'served', icon: 'check', value: d?.served, label: 'زبون خلص' },
  ];
  return (
    <div className={styles.home} data-smart-home>
      {err && <p className={`err ${styles.full}`} role="alert">{err}</p>}
      <section className={`card grid gap-2 ${styles.full}`} aria-labelledby="smart-home-summary">
        <h2 className="h3" id="smart-home-summary">{t('ملخص النهارده')}</h2>
        <div className={styles.metrics}>
          {metrics.filter(m => typeof m.value === 'number' && Number.isFinite(m.value)).map(m => {
            const body = <><Icon name={m.icon} size={24} /><b className="num">{n(m.value!)}</b><span>{t(m.label)}</span></>;
            const cls = `${styles.metric}${m.urgent ? ' ' + styles.urgent : ''}`;
            return m.target ? <button type="button" key={m.key} className={cls} onClick={() => onGo(m.target!)}>{body}</button> : <div key={m.key} className={cls}>{body}</div>;
          })}
        </div>
        {!d && !err && <Loading label={t('بنحمّل النهارده...')} />}
      </section>
      {next && (
        <section className={styles.next} aria-labelledby="smart-home-next">
          <h2 className="h3" id="smart-home-next"><Icon name="calendar" size={22} /> {t('الزبون القادم')}</h2>
          <div className="between"><b>{next.name || t('زبون')}</b><b className="num">{hm(next.at)}</b></div>
          <p>{svcList(next.services ?? [])}</p>
          <p>{t('متبقي {n} دقيقة', { n: n(Math.max(0, Math.ceil((Date.parse(next.at) - now) / 60000))) })}</p>
          <button type="button" className="btn" onClick={() => onGo('requests')}>{t('الحجوزات المؤكدة')}</button>
        </section>
      )}
      <section className={`card grid gap-2 ${next ? "" : styles.full}`} aria-labelledby="barber-today-title">
        <h2 className="h3" id="barber-today-title">{t('إجراءات سريعة')}</h2>
        {/* Ehlaqly 2.0: the three everyday actions first, as big tiles */}
        {(show('queue') || show('pos')) && (
          <div className="quick-acts">
            {show('queue') && <button className={`quick-act${booking === 'now' ? ' on' : ''}`} aria-expanded={booking === 'now'} onClick={() => setBooking(booking === 'now' ? false : 'now')}>
              <Icon name="users" size={26} /><span>{t('إضافة زبون')}</span></button>}
            {show('queue') && <button className={`quick-act${booking === 'later' ? ' on' : ''}`} aria-expanded={booking === 'later'} onClick={() => setBooking(booking === 'later' ? false : 'later')}>
              <Icon name="calendar" size={26} /><span>{t('حجز جديد')}</span></button>}
            {show('pos') && <button className="quick-act" onClick={() => onGo('pos')}><Icon name="receipt" size={26} /><span>{t('فاتورة جديدة')}</span></button>}
          </div>
        )}
        <div className="desk-today-actions">
          {show('requests') && <button className="btn ghost" onClick={() => onGo('requests')}><Icon name="bell" size={20} />{t('الطلبات')}{typeof d?.requests === 'number' ? ` (${n(d.requests)})` : ''}</button>}
          {show('queue') && <button className="btn ghost" onClick={() => onGo('queue')}><Icon name="chair" size={20} />{t('الدور والكراسي')}{typeof d?.waiting === 'number' ? ` (${n(d.waiting)})` : ''}</button>}
          {owner && onExpense && show('accounts') && <button className="btn ghost" onClick={onExpense}><Icon name="wallet" size={20} />{t('مصروف جديد')}</button>}
        </div>
      </section>
      {note && <p className={`note ok ${styles.full}`} role="status"><Icon name="check" size={18} /><span>{note}</span></p>}
      {/* decision 47: a short task opens in a bottom sheet; long ones (sale, accounts, services) are their own pages */}
      {booking && (
        <div className="sheet-back" onClick={() => setBooking(false)} onKeyDown={(e) => { if (e.key === 'Escape') setBooking(false); }}>
          <div className="sheet sheet-card" role="dialog" aria-modal="true" aria-labelledby="desk-book-title" onClick={(e) => e.stopPropagation()}>
            <DeskBooking key={booking} start={booking} shopId={shopId} onClose={() => setBooking(false)} onDone={(m) => { setBooking(false); setNote(m); void load(); }} />
          </div>
        </div>
      )}
      <div className={styles.full}>
        {simple || (!show('pos') && !show('accounts'))
          ? <SimpleStats shopId={shopId} />
          : <HomeNumbersCard shopId={shopId} hide={hide} onHide={onHide} order={order} onOrder={onOrder} onReport={show('report') ? () => onGo('report') : undefined} />}
      </div>
      {d && (
        <>
          {((show('requests') && d.requests > 0) || (d.low_stock ?? []).some(i => show(i.kind === 'drink' ? 'drinks' : 'products'))) && (
            <section className="card grid gap-2" aria-labelledby="smart-home-attention">
              <h2 className="desk-h" id="smart-home-attention"><Icon name="bell" size={22} />{t('محتاج اهتمامك')}</h2>
              {show('requests') && d.requests > 0 && <button type="button" className="note warn dash-note" onClick={() => onGo('requests')}><Icon name="bell" size={18} /><span>{n(d.requests)} {t('طلب مستني ردك')}</span></button>}
              {(d.low_stock ?? []).filter(i => show(i.kind === 'drink' ? 'drinks' : 'products')).slice(0, 4).map(i => <button key={i.id} type="button" className="note warn dash-note" onClick={() => onGo(i.kind === 'drink' ? 'drinks' : 'products')}><Icon name="alert" size={18} /><span>{t('قرب يخلص:')} {i.name} ({n(i.stock)})</span></button>)}
            </section>
          )}
          {show('queue') && chairs !== null && chairs.length > 0 && (
            <section className="card grid gap-2" aria-labelledby="smart-home-chairs">
              <div className="between"><h2 className="desk-h" id="smart-home-chairs"><Icon name="chair" size={22} />{t('الكراسي')}</h2><button type="button" className="btn sm ghost" onClick={() => onGo('queue')}>{t('الدور والكراسي')}</button></div>
              <div className={styles.chairs}>{chairs.map(c => { const state = chairPresentation(c.status, c.off_reason); return <div key={c.id} className={styles.chair} data-tone={state.tone}><Icon name="chair" size={26} /><b>{c.label || c.barber || n(c.position + 1)}</b><span>{t(state.label)}</span>{c.status === 'busy' && c.ends_at && Number.isFinite(Date.parse(c.ends_at)) && <small className="num">{hm(c.ends_at)}</small>}</div>; })}</div>
            </section>
          )}

          {show('pos') && <UnbilledBookings key={shopId} shopId={shopId} refresh={d} onBill={onBill} />}

          {hasTimeline && (!next || upcoming.length > 1) && <section className="card grid gap-2" aria-labelledby="smart-home-timeline">
            <h2 className="desk-h" id="smart-home-timeline"><Icon name="clock" size={20} />{next ? t('باقي المواعيد') : t('مواعيد النهارده')}</h2>
            {!upcoming.length ? <div className="empty-ico"><Icon name="calendar" size={36} /><span>{t('مفيش حجوزات جاية النهارده.')}</span>
              {show('queue') && <button type="button" className="btn sm" onClick={() => setBooking('later')}><Icon name="plus" size={16} />{t('حجز جديد')}</button>}</div> : upcoming.filter(item => item.id !== next?.id).map((t) => (
              <button key={t.id} className="qitem receipt-row" disabled={!show(simple || t.status === 'booked' ? 'requests' : 'queue')} onClick={() => onGo(simple || t.status === 'booked' ? 'requests' : 'queue')}>
                <span className="qno num">{t.scheduled ? (cairoDay(new Date(t.at)) === cairoDay() ? hm(t.at) : new Date(t.at).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })) : `#${t.no}`}</span>
                <div className="qmain"><b>{t.name || tr('زبون')}</b>{svcList(t.services ?? [])}</div>
                <span className={`pill ${t.status === 'serving' ? 'busy' : t.status === 'booked' ? 'app' : 'ok'}`}>
                  {t.status === 'serving' ? tr('بيحلق') : t.status === 'booked' ? tr('ميعاد') : t.status === 'called' ? tr('اتنادى') : tr('في الدور')}</span>
              </button>
            ))}
          </section>}
        </>
      )}
      <section className={`card grid gap-2 ${styles.full}`}>
        <h2 className="desk-h"><Icon name="sliders" size={20} />{t('كل الأقسام')}</h2>
        <div className="dash-tiles">
          {tiles.map((t) => <button key={t.k} className="dash-tile" onClick={() => onGo(t.k)}><Icon name={t.icon} size={26} /><span>{tr(t.label)}</span></button>)}
          {shortcuts.map(tile => <button key={tile.key} className="dash-tile" onClick={tile.open}><Icon name={tile.icon} size={26} /><span>{t(tile.label)}</span></button>)}
        </div>
      </section>
      {show('pos') && s && s.invoices > 0 && Number.isFinite(s.average) && <span className="muted small" style={{ textAlign: 'center' }}>{n(s.invoices)} {t('فاتورة النهارده · متوسط')} {money(s.average)}</span>}
    </div>
  );
}

type Unbilled = {
  id: string; name: string; at: string; no: number | null; phone: string | null;
  services: string[]; price: number; pay_discount: number | null;
};

function UnbilledBookings({ shopId, refresh, onBill }: { shopId: string; refresh: Dash; onBill: (p: Prefill) => void }) {
  const t = useT();
  const [previous, setPrevious] = useState<Pick<Unbilled, 'at' | 'id'>[]>([]);
  const [page, setPage] = useState<{ rows: Unbilled[]; hasMore: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cursor = previous.at(-1);
  useEffect(() => {
    let current = true;
    void call<{ rows: Unbilled[]; hasMore: boolean }>('shop_unbilled_history', {
      p_shop: shopId, p_before: cursor?.at ?? null, p_before_id: cursor?.id ?? null,
    }).then((result) => {
      if (current) { setPage(result); setError(null); }
    }).catch((err) => {
      if (current) { setPage(null); setError((err as Error).message); }
    });
    return () => { current = false; };
  }, [cursor, refresh, shopId]);

  if (!previous.length && !error && !page?.rows.length) return null;
  return <section className="grid gap-2">
    <h2 className="desk-h"><Icon name="receipt" size={20} />{t('خلصوا ومحتاجين فاتورة')}</h2>
    {error && <p className="err" role="alert">{error}</p>}
    {!page && !error && <Loading />}
    {page?.rows.map((entry) => (
      <button key={entry.id} className="qitem receipt-row" onClick={() => onBill({
        ticketId: entry.id, name: entry.name, phone: entry.phone, services: entry.services,
        total: entry.price, discount: entry.pay_discount ?? 0,
      })}>
        {entry.no !== null && <span className="qno num">#{entry.no}</span>}
        <div className="qmain">
          <b>{entry.name || t('زبون')}</b>{svcList(entry.services)} · {new Date(entry.at).toLocaleString(uiLocale(), {
            day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo',
          })}
        </div>
        <span className="pill app">{t('احسب')}</span>
      </button>
    ))}
    {(previous.length > 0 || page?.hasMore) && <div className="actions two">
      <button className="btn sm ghost" disabled={!previous.length} onClick={() => {
        setPage(null); setPrevious((stack) => stack.slice(0, -1));
      }}>{t('الصفحة السابقة')}</button>
      <button className="btn sm ghost" disabled={!page?.hasMore} onClick={() => {
        const last = page?.rows.at(-1);
        if (last) { setPage(null); setPrevious((stack) => [...stack, { at: last.at, id: last.id }]); }
      }}>{t('الصفحة التالية')}</button>
    </div>}
  </section>;
}

/**
 * «الأرقام» (master plan R7.2–R7.5): numbers only, for a period, each next to the period before it.
 * Expenses and profit come back only for the owner. Each person hides the cards they don't want (shop_home_cards_set).
 */
function HomeNumbersCard({ shopId, hide, onHide, order, onOrder, onReport }: { shopId: string; hide: string[] | null; onHide: (h: string[]) => void;
  order: string[] | null; onOrder: (o: string[]) => void; onReport?: () => void }) {
  const t = useT();
  const [r, setR] = useState<HomeRange>('day');
  const today = cairoDay();
  const [custom, setCustom] = useState({ from: today.slice(0, 8) + '01', to: today });
  const [d, setD] = useState<HomeNumbers | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const { from, to } = homeSpan(r, today, custom);
  const ok = r !== 'custom' || customOk(from, to);
  useEffect(() => {
    if (!ok) return;
    let live = true;
    setD(null); setErr(null);
    call<HomeNumbers>('shop_home_numbers', { p_shop: shopId, p_from: from, p_to: to })
      .then((x) => { if (live) setD(x); }).catch((e) => { if (live) setErr((e as Error).message); });
    return () => { live = false; };
  }, [shopId, from, to, ok]);
  const hidden = new Set(hide ?? []);
  const cards = orderCards(HOME_CARDS.filter((c) => d && d.cur[c.k] != null), order);
  const move = async (k: string, dir: -1 | 1) => {
    const next = moveCard(cards.map((c) => c.k), k, dir);
    onOrder(next);
    try { onOrder(await call<string[]>('shop_home_cards_order_set', { p_shop: shopId, p_order: next })); } catch (e) { setErr((e as Error).message); }
  };
  const toggle = async (k: string) => {
    const next = hidden.has(k) ? [...hidden].filter((x) => x !== k) : [...hidden, k];
    try { onHide(await call<string[]>('shop_home_cards_set', { p_shop: shopId, p_hide: next })); } catch (e) { setErr((e as Error).message); }
  };
  const fmtDay = (x: string) => new Date(x + 'T12:00:00').toLocaleDateString(uiLocale(), { day: 'numeric', month: 'numeric' });
  return (
    <section className="card grid gap-2" aria-labelledby="home-numbers-title">
      <div className="between">
        <h2 className="h3" id="home-numbers-title">{t('الأرقام')}</h2>
        <span className="row">
          {onReport && <button type="button" className="btn sm ghost" onClick={onReport}>{t('التقارير')}</button>}
          <button type="button" className="btn sm ghost" aria-pressed={editing} onClick={() => setEditing(!editing)}><Icon name="sliders" size={16} />{t('الكروت')}</button>
        </span>
      </div>
      <div className="range-seg home-range" role="tablist">
        {HOME_RANGES.map(([k, l]) => <button key={k} role="tab" aria-selected={r === k} className={r === k ? 'on' : ''} onClick={() => setR(k)}>{t(l)}</button>)}
      </div>
      {r === 'custom' && (
        <div className="two-inputs">
          <label className="field"><span className="small muted">{t('من')}</span><input className="input" type="date" value={custom.from} max={today} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></label>
          <label className="field"><span className="small muted">{t('لحد')}</span><input className="input" type="date" value={custom.to} max={today} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></label>
        </div>
      )}
      {!ok && <p className="err">{t('اختار مدة صح، سنة على الأكتر.')}</p>}
      {editing && d && (
        <div className="grid gap-1">
          <span className="small muted">{t('الكروت اللي تظهر لك إنت بس، وترتيبها:')}</span>
          <ol className="card-order">{cards.map((c, i) => (
            <li key={c.k} className="between">
              <button type="button" className={`chip${hidden.has(c.k) ? '' : ' on'}`} aria-pressed={!hidden.has(c.k)} onClick={() => void toggle(c.k)}>{t(c.label)}</button>
              <span className="row">
                <button type="button" className="icon-btn" disabled={i === 0} aria-label={t('طلّع {name} لفوق', { name: t(c.label) })} onClick={() => void move(c.k, -1)}><Icon name="chevronUp" size={16} /></button>
                <button type="button" className="icon-btn" disabled={i === cards.length - 1} aria-label={t('نزّل {name} لتحت', { name: t(c.label) })} onClick={() => void move(c.k, 1)}><Icon name="chevronDown" size={16} /></button>
              </span>
            </li>))}</ol>
        </div>
      )}
      {err && <p className="err">{err}</p>}
      {ok && !d && !err && <div className="empty">{t('بنحسب...')}</div>}
      {d && (
        <>
          <div className="kpi-grid">
            {cards.filter((c) => !hidden.has(c.k)).map((c) => {
              const cur = d.cur[c.k] ?? 0, prev = d.prev[c.k] ?? 0;
              const ch = homeDelta(cur, prev);
              return (
                <div key={c.k} className={`kpi${c.k === 'profit' && cur < 0 ? ' warn' : ''}`}>
                  <Icon name={c.icon} size={22} /><b className="num">{c.k === 'customers' ? n(cur) : money(cur)}</b><span>{t(c.label)}</span>
                  {/* only a change is shown (owner, 2026-12-10); the earlier figure stays in the tooltip */}
                  {ch.dir !== 'same' && (
                    <span className={`kpi-delta ${ch.dir}`} title={`${t('قبلها')} ${c.k === 'customers' ? n(prev) : money(prev)}`}>
                      {t('{v0} {v1}', { v0: ch.dir === 'up' ? '▲' : '▼', v1: ch.pct == null ? t('جديد') : `${n(ch.pct)}٪` })}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <span className="muted small">{t('مقارنة بـ')} {d.prev_from === d.prev_to ? fmtDay(d.prev_from) : `${fmtDay(d.prev_from)} – ${fmtDay(d.prev_to)}`} · {n(d.cur.invoices)} {t('فاتورة')}</span>
        </>
      )}
    </section>
  );
}
