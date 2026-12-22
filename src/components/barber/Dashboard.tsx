'use client';
import { uiLocale } from '@/lib/i18n';
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Loading } from '@/components/ui';
import Icon from '@/components/Icon';
import { openBookingChat } from '@/components/BookingChat';
import { call, type RpcName } from '@/lib/sb';
import { useLive } from '@/lib/live';
import { svcList } from '@/lib/catalog';
import { matchesSearch } from '@/lib/search-text';
import { useT } from '@/lib/prefs-context';
import type { Sales } from './SalesReport';
import { cairoDay, money, n, type Prefill } from './pos-lib';
import { HOME_CARDS, HOME_MODULES, HOME_RANGES, cleanHomeModuleHide, customOk, homeDelta, homeSpan, moveCard, moveHomeModule, orderCards, orderHomeModules, type HomeModuleKey, type HomeNumbers, type HomeRange } from './home-lib';
import DeskBooking from './DeskBooking';
import styles from './SmartHome.module.css';
import {
  arrivalPresentation, bookingStatusPresentation, chairPresentation, completeHomeTimeline, enrichHomeAppointments,
  formatHomeSchedule, homeBookingActions, homeCountdown, nextHomeAppointment,
  type HomeAcceptedMeta, type HomeAppointment, type HomeChair, type HomeQueueMeta,
} from './smart-home-lib';
import type { View } from '@/lib/desk-view';
import SimpleStats from './SimpleStats';

type Dash = {
  day: string; sales: Sales; bookings: number; served: number; waiting: number; requests: number; free_slots: number; next_free: string | null;
  upcoming: HomeAppointment[];
  low_stock: { id: string; name: string; stock: number; kind: string }[];
};
/** Today's date in the shop's time zone (Cairo); the greeting is already in the shop header. */
const todayLabel = (ms: number) => new Intl.DateTimeFormat(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' }).format(ms);
type HomeAct = (fn: RpcName, args: Record<string, unknown>, ok?: string) => Promise<boolean>;
export type Go = 'pos' | 'requests' | 'queue' | 'report' | 'invoices' | 'customers' | 'services' | 'products' | 'drinks' | 'shop' | 'custom' | 'accounts';
export type DeskTile = { key: string; label: string; icon: string; open: () => void };
const hm = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/** Home shortcuts reuse the same permission-filtered, per-person favourites as «المزيد». */
export type HomeFavorites = {
  items: DeskTile[];
  options: DeskTile[];
  keys: string[] | null;
  busy: boolean;
  error: boolean;
  toggle: (key: string) => void | Promise<void>;
};
const EMPTY_HOME_FAVORITES: HomeFavorites = { items: [], options: [], keys: null, busy: false, error: false, toggle: () => {} };

/** الرئيسية: today in numbers, what is next, and one tap to every permitted section. */
export default function Dashboard({
  shopId, simple, onGo, onBill, show = () => true, chain = false, owner = false, onExpense, onMarketing,
  hide, onHide, order = null, onOrder = () => {}, shortcuts, chairs = null, accepted, queue, onAct,
  moduleHide, moduleOrder, onModuleHide = () => {}, onModuleOrder = () => {}, favorites = EMPTY_HOME_FAVORITES, view = 'easy', onView = () => {},
}: {
  shopId: string; simple: boolean; onGo: (t: Go) => void; onBill: (p: Prefill) => void; show?: (k: Go) => boolean; chain?: boolean;
  owner?: boolean; onExpense?: () => void; onMarketing?: () => void; hide: string[] | null; onHide: (h: string[]) => void;
  order?: string[] | null; onOrder?: (o: string[]) => void; shortcuts: DeskTile[]; chairs?: HomeChair[] | null;
  accepted?: readonly HomeAcceptedMeta[]; queue?: readonly HomeQueueMeta[]; onAct?: HomeAct;
  moduleHide?: string[]; moduleOrder?: string[]; onModuleHide?: (h: string[]) => void; onModuleOrder?: (o: string[]) => void; favorites?: HomeFavorites; view?: View; onView?: (v: View) => void;
}) {
  const tr = useT();
  const t = useT();
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [booking, setBooking] = useState<false | 'now' | 'later'>(false);
  const [note, setNote] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [customizing, setCustomizing] = useState(false);
  const [moduleHideState, setModuleHideState] = useState<string[]>(cleanHomeModuleHide(moduleHide));
  const [moduleOrderState, setModuleOrderState] = useState<HomeModuleKey[]>(orderHomeModules(moduleOrder));
  const [moduleSaving, setModuleSaving] = useState(false);
  const [moduleError, setModuleError] = useState(false);
  const moduleSave = useRef(false);
  const customizeTrigger = useRef<HTMLButtonElement | null>(null);
  const customizeDialog = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!customizing) return;
    const opener = customizeTrigger.current;
    const frame = window.requestAnimationFrame(() => {
      customizeDialog.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      opener?.focus();
    };
  }, [customizing]);
  useEffect(() => { setModuleHideState(cleanHomeModuleHide(moduleHide)); }, [moduleHide]);
  useEffect(() => { setModuleOrderState(orderHomeModules(moduleOrder)); }, [moduleOrder]);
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
  const [sectionSearch, setSectionSearch] = useState('');
  const [expanded, setExpanded] = useState(false);
  const sections: DeskTile[] = [
    ...all.filter(item => show(item.k)).map(item => ({ key: item.k, label: item.label, icon: item.icon, open: () => onGo(item.k) })),
    ...shortcuts,
  ];
  const searchable = sections.length > 4;
  const matches = searchable && sectionSearch.trim()
    ? sections.filter(item => matchesSearch(tr(item.label), sectionSearch)) : sections;
  const s = d?.sales;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(id); }, []);
  const upcoming = enrichHomeAppointments(completeHomeTimeline(d?.upcoming ?? [], accepted), accepted, chairs, queue)
    .filter(item => show(simple || item.status === 'booked' ? 'requests' : 'queue'));
  const hasTimeline = show('requests') || show('queue');
  const next = show('requests') ? nextHomeAppointment(upcoming, now) : undefined;
  const runHomeAction = async (key: string, fn: RpcName, args: Record<string, unknown>) => {
    if (!onAct || busyAction) return;
    setBusyAction(key);
    try {
      if (await onAct(fn, args)) void load();
    } finally {
      setBusyAction(null);
    }
  };
  const scheduleLabel = (iso: string) => {
    const formatted = formatHomeSchedule(iso, now, uiLocale());
    if (!formatted) return null;
    if (formatted.dateKind === 'today') return `${t('النهارده')} · ${formatted.time}`;
    if (formatted.dateKind === 'tomorrow') return `${t('بكرة')} · ${formatted.time}`;
    return `${formatted.dateLabel} · ${formatted.time}`;
  };
  const countdownLabel = (iso: string) => {
    const cd = homeCountdown(iso, now, uiLocale());
    return cd ? t(cd.key, cd.vars) : null;
  };
  const moduleOrderKeys = orderHomeModules(moduleOrderState);
  const hiddenModules = new Set(cleanHomeModuleHide(moduleHideState));
  const availableModules = HOME_MODULES.filter((m) => {
    switch (m.k) {
      case 'summary': case 'numbers': case 'sections': return true;
      case 'next': return show('requests');
      case 'quick': return show('queue') || show('pos') || (owner && show('accounts'));
      case 'attention': return show('requests') || show('products') || show('drinks');
      case 'chairs': return show('queue');
      case 'unbilled': return show('pos');
      case 'timeline': return hasTimeline;
      case 'favorites': return favorites.options.length > 0;
    }
  }).map((m) => m.k);
  const availableSet = new Set<HomeModuleKey>(availableModules);
  const visibleNext = !!next && !hiddenModules.has('next');
  const saveModules = async (nextHide: string[], nextOrder: HomeModuleKey[]) => {
    if (moduleSave.current) return;
    moduleSave.current = true; setModuleSaving(true); setModuleError(false);
    try {
      const saved = await call<{ hide: string[]; order: string[] }>('shop_home_modules_set', {
        p_shop: shopId, p_hide: cleanHomeModuleHide(nextHide), p_order: nextOrder,
      });
      setModuleHideState(cleanHomeModuleHide(saved.hide));
      setModuleOrderState(orderHomeModules(saved.order));
      onModuleHide(cleanHomeModuleHide(saved.hide));
      onModuleOrder(orderHomeModules(saved.order));
    } catch { setModuleError(true); }
    finally { moduleSave.current = false; setModuleSaving(false); }
  };
  const toggleModule = (key: HomeModuleKey) => {
    if (moduleSaving || !availableSet.has(key) || key === 'sections') return;
    const nextHide = hiddenModules.has(key) ? moduleHideState.filter((k) => k !== key) : [...moduleHideState, key];
    void saveModules(nextHide, moduleOrderKeys);
  };
  const moveModule = (key: HomeModuleKey, dir: -1 | 1) => {
    if (moduleSaving) return;
    void saveModules(moduleHideState, moveHomeModule(moduleOrderKeys, key, dir, availableModules));
  };

  const metrics: { key: string; icon: string; value: number | undefined; label: string; target?: Go; urgent?: boolean }[] = [
    ...(show('requests') ? [{ key: 'bookings', icon: 'calendar', value: d?.bookings, label: 'حجز النهارده', target: 'requests' as Go }, { key: 'requests', icon: 'bell', value: d?.requests, label: 'طلب مستني ردك', target: 'requests' as Go, urgent: (d?.requests ?? 0) > 0 }] : []),
    ...(show('queue') ? [{ key: 'waiting', icon: 'users', value: d?.waiting, label: 'في الدور', target: 'queue' as Go }, { key: 'free', icon: 'chair', value: chairs?.filter(c => c.status === 'free').length, label: 'كرسي فاضي', target: 'queue' as Go }] : []),
    ...(hasTimeline ? [{ key: 'slots', icon: 'clock', value: d?.free_slots, label: d?.next_free ? t('مكان فاضي · أقربهم {v0}', { v0: hm(d.next_free) }) : t('مكان فاضي النهارده') }] : []),
    { key: 'served', icon: 'check', value: d?.served, label: 'زبون خلص' },
  ];

  // Keep all actionable counts in the compact overview. Never hide an outstanding request.
  const liveMetrics = metrics.filter(m => typeof m.value === 'number' && Number.isFinite(m.value));
  const primary = liveMetrics.filter(m => m.target);
  const compact = view === 'easy' && primary.length > 0 && liveMetrics.length > primary.length;
  const summary = compact && !expanded ? primary : liveMetrics;
  // today's sales come from shop_sales_report, already scoped by the server to what this role may see
  const showSales = show('pos') || show('accounts') || show('report');
  const progress = d && show('queue') && d.served + d.waiting > 0 ? { done: d.served, left: d.waiting } : null;
  const tones = (chairs ?? []).map(c => chairPresentation(c.status, c.off_reason).tone);
  const chairCount = show('queue') && tones.length > 0 ? {
    free: tones.filter(x => x === 'free').length, busy: tones.filter(x => x === 'busy').length,
    waiting: tones.filter(x => x === 'waiting').length, off: tones.filter(x => x === 'off').length,
  } : null;
  const modules: Record<HomeModuleKey, ReactNode> = {
    summary: <section className={`card ${styles.today} ${styles.full}`} aria-labelledby="smart-home-summary">
      <div className={styles.summaryHead}>
        <div className={styles.todayTitle}>
          <span className={styles.eyebrow}><i className={styles.liveDot} aria-hidden="true" />{todayLabel(now)}</span>
          <h2 className="h3" id="smart-home-summary">{t('ملخص النهارده')}</h2>
        </div>
        {compact && <button type="button" aria-expanded={expanded} aria-controls="home-metrics" onClick={() => setExpanded(v => !v)}>
          {expanded ? t('أرقام أقل') : t('باقي الأرقام')}<Icon name="chevronDown" size={16} />
        </button>}
      </div>
      {showSales && s && <button type="button" className={styles.sales} onClick={() => onGo(show('report') && !simple ? 'report' : 'invoices')}>
        <span className={styles.salesIco}><Icon name="cash" size={24} /></span>
        <span className={styles.salesText}>
          <span>{t('مبيعات النهارده')}</span>
          <b className="num">{money(s.total)}</b>
          <small>{t('{v0} فاتورة', { v0: n(s.invoices) })}{s.invoices > 0 && Number.isFinite(s.average) ? <> · {t('متوسط الفاتورة')} {money(s.average)}</> : null}</small>
        </span>
        <Icon name="chevron" size={18} />
      </button>}
      {progress && <div className={styles.progress}>
        <div className={styles.progressText}><span>{t('خلص {v0} زبون', { v0: n(progress.done) })}</span><span>{t('لسه {v0} في الدور', { v0: n(progress.left) })}</span></div>
        <div className={styles.bar} role="progressbar" aria-label={t('شغل النهارده')} aria-valuemin={0} aria-valuemax={progress.done + progress.left} aria-valuenow={progress.done}>
          <i style={{ inlineSize: `${Math.round(progress.done / (progress.done + progress.left) * 100)}%` }} />
        </div>
      </div>}
      <div className={styles.metrics} id="home-metrics">
        {summary.map((m, i) => {
          const body = <><span className={styles.metricIco}><Icon name={m.icon} size={20} /></span><b className="num">{n(m.value!)}</b><span>{t(m.label)}</span></>;
          const cls = `${styles.metric}${m.urgent ? ' ' + styles.urgent : ''}`;
          const style = { '--i': i } as CSSProperties;
          return m.target ? <button type="button" key={m.key} data-tone={m.key} style={style} className={cls} onClick={() => onGo(m.target!)}>{body}</button> : <div key={m.key} data-tone={m.key} style={style} className={cls}>{body}</div>;
        })}
      </div>
      {chairCount && <button type="button" className={styles.chairStrip} onClick={() => onGo('queue')} aria-label={t('حالة الكراسي، افتح الدور والكراسي')}>
        <Icon name="chair" size={18} />
        <span data-tone="free"><i aria-hidden="true" />{t('فاضي {v0}', { v0: n(chairCount.free) })}</span>
        <span data-tone="busy"><i aria-hidden="true" />{t('بيحلق {v0}', { v0: n(chairCount.busy) })}</span>
        {chairCount.waiting > 0 && <span data-tone="waiting"><i aria-hidden="true" />{t('مستني {v0}', { v0: n(chairCount.waiting) })}</span>}
        {chairCount.off > 0 && <span data-tone="off"><i aria-hidden="true" />{t('مقفول {v0}', { v0: n(chairCount.off) })}</span>}
      </button>}
      {!d && !err && <Loading label={t('بنحمّل النهارده...')} />}
    </section>,
    next: next ? (() => {
      const status = bookingStatusPresentation(next.status);
      const arrival = arrivalPresentation(next.arrival, next.late_min);
      const actions = homeBookingActions(next, { simple, canQueue: show('queue'), canRequests: show('requests'), chairs });
      const when = scheduleLabel(next.at);
      const cd = countdownLabel(next.at);
      return <section className={styles.next} aria-labelledby="smart-home-next">
        <div className="between">
          <h2 className="h3" id="smart-home-next"><Icon name="calendar" size={22} /> {t('الزبون القادم')}</h2>
          <span className={`pill ${status.tone}`}>{t(status.label)}</span>
        </div>
        <div className="between"><b>{next.name || t('زبون')}</b>{when && <b className="num">{when}</b>}</div>
        {next.services?.length ? <p>{svcList(next.services, t)}</p> : null}
        <div className={styles.nextMeta}>
          {next.barber && <span className="row"><Icon name="scissors" size={14} /><span>{next.barber}</span></span>}
          {arrival && <span className={`pill ${arrival.tone}`}>{t(arrival.label, arrival.lateMin ? { v0: arrival.lateMin } : undefined)}</span>}
          {cd && <span>{cd}</span>}
        </div>
        <div className={styles.nextActions}>
          <button type="button" className="btn" onClick={() => onGo('requests')}>{t('الحجوزات المؤكدة')}</button>
          {actions.chatGroupId && <button type="button" className="btn" onClick={() => openBookingChat(actions.chatGroupId!)}><Icon name="chat" size={16} />{t('تواصل مع الزبون')}</button>}
        </div>
      </section>;
    })() : null,
    quick: <section className={`card grid gap-2 ${visibleNext ? '' : styles.full}`} aria-labelledby="barber-today-title">
      <h2 className="h3" id="barber-today-title">{t('إجراءات سريعة')}</h2>
      {(show('queue') || show('pos')) && <div className="quick-acts">
        {show('queue') && <button className={`quick-act${booking === 'now' ? ' on' : ''}`} aria-expanded={booking === 'now'} onClick={() => setBooking(booking === 'now' ? false : 'now')}>
          <Icon name="users" size={26} /><span>{t('إضافة زبون')}</span></button>}
        {show('queue') && <button className={`quick-act${booking === 'later' ? ' on' : ''}`} aria-expanded={booking === 'later'} onClick={() => setBooking(booking === 'later' ? false : 'later')}>
          <Icon name="calendar" size={26} /><span>{t('حجز جديد')}</span></button>}
        {show('pos') && <button className="quick-act" onClick={() => onGo('pos')}><Icon name="receipt" size={26} /><span>{t('فاتورة جديدة')}</span></button>}
        {onMarketing && <button className="quick-act" onClick={onMarketing}><Icon name="rocket" size={26} /><span>{t('سوّق لمحلك')}</span></button>}
      </div>}
      <div className="desk-today-actions">
        {show('requests') && <button className="btn ghost" onClick={() => onGo('requests')}><Icon name="bell" size={20} />{t('الطلبات')}{typeof d?.requests === 'number' ? ` (${n(d.requests)})` : ''}</button>}
        {show('queue') && <button className="btn ghost" onClick={() => onGo('queue')}><Icon name="chair" size={20} />{t('الدور والكراسي')}{typeof d?.waiting === 'number' ? ` (${n(d.waiting)})` : ''}</button>}
        {owner && onExpense && show('accounts') && <button className="btn ghost" onClick={onExpense}><Icon name="wallet" size={20} />{t('مصروف جديد')}</button>}
      </div>
    </section>,
    numbers: <div className={styles.full}>
      {simple
        ? <SimpleStats shopId={shopId} />
        : <HomeNumbersCard shopId={shopId} hide={hide} onHide={onHide} order={order} onOrder={onOrder} onReport={show('report') ? () => onGo('report') : undefined} />}
    </div>,
    attention: d && ((show('requests') && d.requests > 0) || (d.low_stock ?? []).some(i => show(i.kind === 'drink' ? 'drinks' : 'products'))) ? <section className="card grid gap-2" aria-labelledby="smart-home-attention">
      <h2 className="desk-h" id="smart-home-attention"><Icon name="bell" size={22} />{t('محتاج اهتمامك')}</h2>
      {show('requests') && d.requests > 0 && <button type="button" className="note warn dash-note" onClick={() => onGo('requests')}><Icon name="bell" size={18} /><span>{n(d.requests)} {t('طلب مستني ردك')}</span></button>}
      {(d.low_stock ?? []).filter(i => show(i.kind === 'drink' ? 'drinks' : 'products')).slice(0, 4).map(i => <button key={i.id} type="button" className="note warn dash-note" onClick={() => onGo(i.kind === 'drink' ? 'drinks' : 'products')}><Icon name="alert" size={18} /><span>{t('قرب يخلص:')} {i.name} ({n(i.stock)})</span></button>)}
    </section> : null,
    chairs: show('queue') && chairs !== null && chairs.length > 0 ? <section className="card grid gap-2" aria-labelledby="smart-home-chairs">
      <div className="between"><h2 className="desk-h" id="smart-home-chairs"><Icon name="chair" size={22} />{t('الكراسي')}</h2><button type="button" className="btn sm ghost" onClick={() => onGo('queue')}>{t('الدور والكراسي')}</button></div>
      <div className={styles.chairs}>{chairs.map(c => { const state = chairPresentation(c.status, c.off_reason); return <div key={c.id} className={styles.chair} data-tone={state.tone}><Icon name="chair" size={26} /><b>{c.label || c.barber || n(c.position + 1)}</b><span>{t(state.label)}</span>{c.status === 'busy' && c.ends_at && Number.isFinite(Date.parse(c.ends_at)) && <small className="num">{hm(c.ends_at)}</small>}</div>; })}</div>
    </section> : null,
    unbilled: d && show('pos') ? <UnbilledBookings key={shopId} shopId={shopId} refresh={d} onBill={onBill} /> : null,
    timeline: d && hasTimeline && (!visibleNext || upcoming.length > 1) ? <section className="card grid gap-2" aria-labelledby="smart-home-timeline">
      <h2 className="desk-h" id="smart-home-timeline"><Icon name="clock" size={20} />{visibleNext ? t('باقي المواعيد') : t('المواعيد والدور')}</h2>
      {!upcoming.length ? <div className="empty-ico"><Icon name="calendar" size={36} /><span>{t('مفيش حجوزات جاية.')}</span>
        {show('queue') && <button type="button" className="btn sm" onClick={() => setBooking('later')}><Icon name="plus" size={16} />{t('حجز جديد')}</button>}</div> : upcoming.filter(item => !visibleNext || item.id !== next?.id).map((item) => {
          const target: Go = simple || item.status === 'booked' ? 'requests' : 'queue';
          const status = bookingStatusPresentation(item.status);
          const arrival = arrivalPresentation(item.arrival, item.late_min);
          const actions = homeBookingActions(item, { simple, canQueue: show('queue'), canRequests: show('requests'), chairs });
          const when = item.scheduled ? scheduleLabel(item.at) : `#${item.no}`;
          const cd = item.scheduled && item.status === 'booked' ? countdownLabel(item.at) : null;
          const hasAction = !!(actions.arriveChairId || actions.startChairId || actions.callTicketId || actions.chatGroupId);
          return <div key={item.id} className={styles.timelineItem}>
            <button type="button" className={styles.timelineMain} disabled={!show(target)} onClick={() => onGo(target)}>
              {when && <span className="qno num">{when}</span>}
              <div className="qmain">
                <b>{item.name || tr('زبون')}</b>
                {item.services?.length ? <span>{svcList(item.services, t)}</span> : null}
                <div className={styles.timelineMeta}>
                  {item.barber && <span className="row"><Icon name="scissors" size={14} /><span>{item.barber}</span></span>}
                  {cd && <span>{cd}</span>}
                </div>
              </div>
              <span className={`pill ${status.tone}`}>{t(status.label)}</span>
            </button>
            {(arrival || hasAction) && <div className={styles.timelineActions}>
              {arrival && <span className={`pill ${arrival.tone}`}>{t(arrival.label, arrival.lateMin ? { v0: arrival.lateMin } : undefined)}</span>}
              {actions.arriveChairId && onAct && <button type="button" className="btn sm" disabled={busyAction !== null}
                onClick={() => void runHomeAction(`arrive:${item.id}`, 'shop_arrived', { p_chair: actions.arriveChairId })}>{t('وصل، ابدأ')}</button>}
              {actions.startChairId && onAct && <button type="button" className="btn sm" disabled={busyAction !== null}
                onClick={() => void runHomeAction(`start:${item.id}`, 'shop_start_next', { p_chair: actions.startChairId })}><Icon name="scissors" size={15} />{t('ابدأ')}</button>}
              {actions.callTicketId && onAct && <button type="button" className="btn sm ghost" disabled={busyAction !== null}
                onClick={() => void runHomeAction(`call:${item.id}`, 'shop_call_simple', { p_ticket: actions.callTicketId })}><Icon name="bell" size={15} />{t('نادي الزبون')}</button>}
              {actions.chatGroupId && <button type="button" className="btn sm ghost" aria-label={t('تواصل مع الزبون')}
                onClick={() => openBookingChat(actions.chatGroupId!)}><Icon name="chat" size={15} />{t('تواصل مع الزبون')}</button>}
            </div>}
          </div>;
        })}
    </section> : null,
    favorites: <section className="card grid gap-2" aria-labelledby="smart-home-favorites">
      <div className="between"><h2 className="desk-h" id="smart-home-favorites"><Icon name="star" size={20} />{t('اختصاراتك')}</h2>
        <button type="button" className="btn sm ghost" onClick={(event) => { customizeTrigger.current = event.currentTarget; setCustomizing(true); }}>{t('تخصيص')}</button></div>
      {favorites.items.length ? <div className="dash-tiles">
        {favorites.items.map((item) => <button key={item.key} className="dash-tile" onClick={item.open}><Icon name={item.icon} size={26} /><span>{t(item.label)}</span></button>)}
      </div> : <div className="empty-ico"><Icon name="star" size={30} /><span>{t('اختار أقسامك المفضلة عشان تظهر هنا.')}</span>
        <button type="button" className="btn sm" onClick={(event) => { customizeTrigger.current = event.currentTarget; setCustomizing(true); }}>{t('اختار اختصارات')}</button></div>}
    </section>,
    sections: <section className={`card grid gap-2 ${styles.full}`} aria-labelledby="smart-home-sections">
      <h2 className="desk-h" id="smart-home-sections"><Icon name="sliders" size={20} />{t('كل الأقسام')}</h2>
      {searchable && <label className={styles.find}>
        <Icon name="search" size={19} />
        <input type="search" aria-label={t('دوّر في الأقسام')} placeholder={t('دوّر في الأقسام')}
          value={sectionSearch} onChange={event => setSectionSearch(event.target.value)} />
      </label>}
      {matches.length === 0 && searchable && <p role="status" className="muted">{t('مفيش قسم بالاسم ده')}</p>}
      <div className="dash-tiles">
        {matches.map(tile => <button key={tile.key} type="button" className="dash-tile" onClick={tile.open}><Icon name={tile.icon} size={26} /><span>{t(tile.label)}</span></button>)}
      </div>
    </section>,
  };

  return (
    <div className={styles.home} data-smart-home>
      {err && <p className={`err ${styles.full}`} role="alert">{err}</p>}
      <div className={`between ${styles.full}`}>
        <h2 className="h3">{t('الرئيسية')}</h2>
        <button type="button" className="btn sm ghost" onClick={(event) => { customizeTrigger.current = event.currentTarget; setCustomizing(true); }}><Icon name="sliders" size={18} />{t('تخصيص الرئيسية')}</button>
      </div>
      {moduleOrderKeys.map((key) => availableSet.has(key) && !hiddenModules.has(key) && modules[key]
        ? <Fragment key={key}>{modules[key]}</Fragment> : null)}
      {onMarketing && <section className={`${styles.promo} ${styles.full}`} aria-labelledby="home-marketing">
        <span className={styles.promoIco}><Icon name="rocket" size={26} /></span>
        <div>
          <h2 className="h3" id="home-marketing">{t('زباين أكتر لمحلك')}</h2>
          <p>{t('فريق MEDIA ZONE يدير صفحاتك ويعمل إعلاناتك بأسعار نهائية، وإنت مركّز في شغلك.')}</p>
        </div>
        <button type="button" className="btn" onClick={onMarketing}>{t('شوف باقات التسويق')}<Icon name="chevron" size={16} /></button>
      </section>}
      {note && <p className={`note ok ${styles.full}`} role="status"><Icon name="check" size={18} /><span>{note}</span></p>}
      {booking && (
        <div className="sheet-back" onClick={() => setBooking(false)} onKeyDown={(e) => { if (e.key === 'Escape') setBooking(false); }}>
          <div className="sheet sheet-card" role="dialog" aria-modal="true" aria-labelledby="desk-book-title" onClick={(e) => e.stopPropagation()}>
            <DeskBooking key={booking} start={booking} shopId={shopId} onClose={() => setBooking(false)} onDone={(m) => { setBooking(false); setNote(m); void load(); }} />
          </div>
        </div>
      )}
      {customizing && (
        <div className="sheet-back" onClick={() => setCustomizing(false)} onKeyDown={(e) => { if (e.key === 'Escape') setCustomizing(false); }}>
          <div ref={customizeDialog} className="sheet sheet-card" role="dialog" aria-modal="true" aria-labelledby="home-customize-title" onClick={(e) => e.stopPropagation()} onKeyDown={(event) => {
            if (event.key === 'Escape') { event.preventDefault(); setCustomizing(false); return; }
            if (event.key !== 'Tab') return;
            const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'));
            if (!focusable.length) { event.preventDefault(); return; }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
          }}>
            <div className="between"><h2 className="h3" id="home-customize-title">{t('تخصيص الرئيسية')}</h2>
              <button type="button" className="icon-btn" aria-label={t('إغلاق')} onClick={() => setCustomizing(false)}><Icon name="x" size={20} /></button></div>
            <p className="small muted">{t('رتّب أقسام الرئيسية واختار اللي يظهر. الأقسام المتاحة بتتحدد حسب صلاحياتك.')}</p>
            <section className="grid gap-2" aria-label={t('أقسام الرئيسية')}>
              {moduleOrderKeys.filter((key) => availableSet.has(key)).map((key, index, list) => {
                const item = HOME_MODULES.find((module) => module.k === key)!;
                const hidden = hiddenModules.has(key);
                return <div className="set-row" key={key}>
                  <button type="button" className={`chip${hidden ? '' : ' on'}`} aria-pressed={!hidden} disabled={moduleSaving || !item.hideable}
                    onClick={() => toggleModule(key)}>{t(item.label)} · {item.hideable ? t(hidden ? 'مخفي' : 'ظاهر') : t('ثابت')}</button>
                  <span className="row">
                    <button type="button" className="icon-btn" disabled={moduleSaving || index === 0} aria-label={t('طلّع {name} لفوق', { name: t(item.label) })} onClick={() => moveModule(key, -1)}>↑</button>
                    <button type="button" className="icon-btn" disabled={moduleSaving || index === list.length - 1} aria-label={t('نزّل {name} لتحت', { name: t(item.label) })} onClick={() => moveModule(key, 1)}>↓</button>
                  </span>
                </div>;
              })}
            </section>
            {moduleSaving && <p className="small muted" role="status">{t('جاري الحفظ...')}</p>}
            {moduleError && <p className="err small" role="alert">{t('ماقدرناش نحفظ ترتيب الرئيسية. جرّب تاني.')}</p>}
            <section className="grid gap-2" aria-label={t('اختصاراتك')}>
              <h3 className="desk-h">{t('اختصاراتك')}</h3>
              <p className="small muted">{t('اختار لحد ٨ أقسام تظهرلك مباشرة في الرئيسية.')}</p>
              <div className="row flex-wrap">
                {favorites.options.map((item) => {
                  const selected = favorites.keys?.includes(item.key) ?? false;
                  return <button key={item.key} type="button" className={`chip${selected ? ' on' : ''}`} aria-pressed={selected}
                    disabled={!favorites.keys || favorites.busy || (!selected && (favorites.keys?.length ?? 0) >= 8)}
                    onClick={() => void favorites.toggle(item.key)}><Icon name="star" size={16} />{t(item.label)}</button>;
                })}
              </div>
              {favorites.error && <p className="err small" role="alert">{t('المفضلة مش متاحة دلوقتي. جرّب تاني.')}</p>}
            </section>
            <section className="grid gap-2">
              <h3 className="desk-h">{t('طريقة عرض السيستم')}</h3>
              <div className="actions two">
                <button type="button" className={`btn ${view === 'easy' ? '' : 'ghost'}`} aria-pressed={view === 'easy'} onClick={() => onView('easy')}>{t('مبسطة')}</button>
                <button type="button" className={`btn ${view === 'full' ? '' : 'ghost'}`} aria-pressed={view === 'full'} onClick={() => onView('full')}>{t('كاملة')}</button>
              </div>
              <p className="small muted">{t('طريقة العرض بتغيّر شكل السيستم والتسميات بس، ومش بتغيّر صلاحيات الباقة أو دورك.')}</p>
            </section>
          </div>
        </div>
      )}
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
          <b>{entry.name || t('زبون')}</b>{svcList(entry.services, t)} · {new Date(entry.at).toLocaleString(uiLocale(), {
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
