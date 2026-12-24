'use client';
// The shop's side panel (Admin 2.0 §8): who owns it, how active it is, what is missing from its setup,
// its subscription and its last plan invoices; tabs with its latest bookings, reviews, follow-up notes and audit trail (A3.8).
// Read only; the actions stay in the shop card's «⋯» menu.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { call } from '@/lib/sb';
import { fmtCode, uiLocale } from '@/lib/i18n';
import { bookingWhatsApp } from '@/lib/phone';
import { useT } from '@/lib/prefs-context';
import { STATE } from './AdminDashboard';
import { AUDIT_ACTIONS, AUDIT_TABLES, BOOKING_STATUS, CRM_KINDS, CRM_OUTCOMES } from './admin-labels';
import Icon from './Icon';

type Detail = {
  id: string; shop_code?: number; name: string; slug: string; area: string; created_at: string; deleted_at: string | null;
  is_verified: boolean; badge: boolean; admin_hidden: boolean; admin_suspended: boolean; main_shop_id: string | null; approval_status: string | null;
  owner: { name: string | null; phone: string | null; created_at: string | null; last_sign_in: string | null };
  subscription: { plan: string | null; state: string; period_end: string | null; trial_ends_at: string | null };
  team: number; chairs: number; branches: number; bookings_total: number; bookings_30d: number;
  last_booking_at: string | null; last_sale_at: string | null; rating_avg: number; rating_count: number;
  signup_source?: Record<string, string> | null;
  last_use?: { day: string | null; ago: number | null; since: string | null }; frozen_at?: string | null;
  setup: { photo: boolean; hours: boolean; services: boolean; phone: boolean };
  invoices?: { id: string; number: number | null; plan: string; cycle: string; egp: number; status: string; created_at: string }[];
};

// Parts the signed-in role may not read come back null and their tab is hidden.
type Activity = {
  bookings: { id: string; booking_no: number | null; no: number | null; source: string; status: string; created_at: string; scheduled_at: string | null; barber: string | null }[] | null;
  reviews: { ticket_id: string; stars: number; comment: string; reply: string | null; hidden: boolean; at: string; name: string }[] | null;
  notes: { id: string; kind: string; outcome: string | null; body: string; at: string; by: string }[];
  audit: { id: number; at: string; action: string; target_table: string; actor_name: string }[] | null;
};
type Tab = 'overview' | 'bookings' | 'reviews' | 'notes' | 'audit';
const TABS: [Tab, string][] = [['overview', 'نظرة عامة'], ['bookings', 'الحجوزات'], ['reviews', 'التقييمات'], ['notes', 'الملاحظات'], ['audit', 'السجل']];

const num = (x: number | null | undefined) => (x ?? 0).toLocaleString(uiLocale());
const when = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' }) : '—';

export function AdminShopDetail({ shop, onClose }: { shop: string; onClose: () => void }) {
  const tr = useT();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [act, setAct] = useState<Activity | null>(null);
  const [actErr, setActErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setD(null); setErr(null);
    void call<Detail>('admin_shop_detail', { p_shop: shop }).then(setD).catch((e) => setErr((e as Error).message));
    setAct(null); setActErr(null); setTab('overview');
    void call<Activity>('admin_shop_activity', { p_shop: shop }).then(setAct).catch((e) => setActErr((e as Error).message));
  }, [shop]);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);
  const source = ['utm_source', 'utm_medium', 'utm_campaign', 'ref'].map((k) => d?.signup_source?.[k]).filter(Boolean).join(' · ');
  const used = (u: NonNullable<Detail['last_use']>) => u.day
    ? `${new Intl.RelativeTimeFormat(uiLocale(), { numeric: 'auto' }).format(-(u.ago ?? 0), 'day')} · ${when(u.day)}`
    : u.since ? tr('مش معروف. بنسجّل من {day}', { day: when(u.since) }) : tr('مش معروف');
  const INV: Record<string, string> = { pending: tr('مستنية'), paid: tr('مدفوعة'), failed: tr('اترفضت'), void: tr('اتلغت') };
  const SETUP: [keyof Detail['setup'], string][] = [['photo', 'صورة المحل'], ['hours', 'مواعيد الشغل'], ['services', 'الخدمات والأسعار'], ['phone', 'رقم صاحب المحل']];
  return (
    <div className="sheet-back drawer-back" onClick={onClose}>
      <aside className="sheet drawer" role="dialog" aria-modal="true" aria-label={d?.name ?? tr('تفاصيل المحل')} onClick={(e) => e.stopPropagation()}>
        <div className="between">
          <h2 className="h3">{d?.name ?? tr('تفاصيل المحل')}{d?.shop_code != null && <span className="muted small"> #{fmtCode(d.shop_code)}</span>}</h2>
          <button ref={closeRef} type="button" className="btn sm ghost" onClick={onClose} aria-label={tr('اقفل')}><Icon name="x" size={18} /></button>
        </div>
        {err && <p className="err">{err}</p>}
        {!d && !err && <p className="muted small">{tr('بيحمّل…')}</p>}
        {d && <div className="range-seg shop-360-tabs" role="tablist" aria-label={tr('أقسام المحل')}>
          {TABS.filter(([k]) => k === 'overview' || act?.[k] != null).map(([k, l]) =>
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{tr(l)}</button>)}
        </div>}
        {d && tab !== 'overview' && <ShopActivity tab={tab} act={act} err={actErr} />}
        {d && tab === 'overview' && <>
          <div className="chips">
            {d.deleted_at ? <span className="pill busy">{tr('ممسوح')}</span> : <span className={`pill ${d.is_verified ? 'ok' : 'warn'}`}>{tr(d.is_verified ? 'مفعّل' : 'مش مفعّل')}</span>}
            {d.badge && <span className="pill app"><Icon name="shield" size={13} />{tr('موثّق')}</span>}
            {d.admin_suspended && <span className="pill busy">{tr('المحل معلّق')}</span>}
            {d.admin_hidden && <span className="pill warn">{tr('المحل مخفي عن الزبائن')}</span>}
            {d.frozen_at && <span className="pill busy">{tr('متجمد من {day}', { day: when(d.frozen_at) })}</span>}
            {d.main_shop_id && <span className="pill">{tr('فرع')}</span>}
          </div>
          <dl className="kv">
            <dt>{tr('المنطقة')}</dt><dd>{d.area || '—'}</dd>
            <dt>{tr('اتسجّل')}</dt><dd>{when(d.created_at)}</dd>
            <dt>{tr('مصدر التسجيل')}</dt><dd>{source ? <bdi dir="ltr">{source}</bdi> : tr('مش معروف')}</dd>
            <dt>{tr('الباقة')}</dt><dd>{tr(STATE[d.subscription.state] ?? d.subscription.state)}{d.subscription.plan ? ` · ${d.subscription.plan}` : ''}</dd>
            <dt>{tr('الاشتراك لحد')}</dt><dd>{when(d.subscription.period_end ?? d.subscription.trial_ends_at)}</dd>
          </dl>

          <h3 className="h4">{tr('صاحب المحل')}</h3>
          <dl className="kv">
            <dt>{tr('الاسم')}</dt><dd>{d.owner.name || '—'}</dd>
            <dt>{tr('الموبايل')}</dt><dd><bdi className="num" dir="ltr">{d.owner.phone || '—'}</bdi></dd>
            <dt>{tr('آخر دخول')}</dt><dd>{when(d.owner.last_sign_in)}</dd>
          </dl>
          {!d.deleted_at && d.owner.phone && <div className="chips">
            <a className="chip" href={`tel:${d.owner.phone}`}><Icon name="phone" size={14} />{tr('اتصل')}</a>
            {bookingWhatsApp(d.owner.phone) && <a className="chip" href={bookingWhatsApp(d.owner.phone)!} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={14} />{tr('واتساب')}</a>}
          </div>}

          <h3 className="h4">{tr('النشاط')}</h3>
          <div className="drawer-kpis">
            <div className="kpi"><b className="num">{num(d.bookings_30d)}</b><span>{tr('حجز آخر 30 يوم')}</span></div>
            <div className="kpi"><b className="num">{num(d.bookings_total)}</b><span>{tr('كل الحجوزات')}</span></div>
            <div className="kpi"><b className="num">{num(d.team)}/{num(d.chairs)}</b><span>{tr('الفريق / الكراسي')}</span></div>
            <div className="kpi"><b className="num">★ {Number(d.rating_avg).toFixed(1)}</b><span>{tr('{n} تقييم', { n: num(d.rating_count) })}</span></div>
          </div>
          <dl className="kv">
            {d.last_use && <><dt>{tr('آخر استخدام للتطبيق')}</dt><dd>{used(d.last_use)}</dd></>}
            <dt>{tr('آخر حجز')}</dt><dd>{when(d.last_booking_at)}</dd>
            <dt>{tr('آخر فاتورة كاشير')}</dt><dd>{when(d.last_sale_at)}</dd>
            <dt>{tr('الفروع')}</dt><dd className="num">{num(d.branches)}</dd>
          </dl>

          <h3 className="h4">{tr('تجهيز المحل')}</h3>
          <ul className="setup-list">
            {SETUP.map(([k, label]) => <li key={k} className={d.setup[k] ? 'ok' : 'warn'}><Icon name={d.setup[k] ? 'check' : 'alert'} size={14} />{tr(label)}</li>)}
          </ul>

          {d.invoices && <>
            <h3 className="h4">{tr('فواتير الباقة')}</h3>
            {!d.invoices.length ? <p className="small muted">{tr('مفيش فواتير لسه.')}</p> : <ul className="grid gap-2">
              {d.invoices.map((i) => <li key={i.id} className="between small">
                <span>{i.number ? `#${i.number} · ` : ''}{i.plan} · {tr(i.cycle === 'year' ? 'سنة' : 'شهر')} · {when(i.created_at)}</span>
                <span className="row"><b className="num">{num(i.egp)} {tr('ج')}</b><span className={`pill ${i.status === 'paid' ? 'ok' : i.status === 'pending' ? 'warn' : 'busy'}`}>{INV[i.status] ?? i.status}</span></span>
              </li>)}
            </ul>}
          </>}

          {!d.deleted_at && d.is_verified && !d.admin_hidden && !d.admin_suspended &&
            <Link className="btn ghost" href={`/s/${d.slug}`} target="_blank"><Icon name="external" size={16} />{tr('افتح صفحة المحل')}</Link>}
        </>}
      </aside>
    </div>
  );
}

function ShopActivity({ tab, act, err }: { tab: Exclude<Tab, 'overview'>; act: Activity | null; err: string | null }) {
  const tr = useT();
  const at = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
  if (err) return <p className="err">{err}</p>;
  if (!act) return <p className="muted small">{tr('بيحمّل…')}</p>;
  const empty = <p className="small muted">{tr('مفيش حاجة لسه.')}</p>;
  if (tab === 'bookings') return !act.bookings?.length ? empty : <ul className="grid gap-2">
    {act.bookings.map((b) => <li key={b.id} className="between small">
      <span>{b.booking_no != null ? `${tr('رقم الحجز')} ${fmtCode(b.booking_no)} · ` : ''}{at(b.scheduled_at ?? b.created_at)}{b.barber ? ` · ${b.barber}` : ''}</span>
      <span className="pill">{tr(BOOKING_STATUS[b.status] ?? b.status)}</span>
    </li>)}
  </ul>;
  if (tab === 'reviews') return !act.reviews?.length ? empty : <ul className="grid gap-2">
    {act.reviews.map((r) => <li key={r.ticket_id} className="grid gap-1 small">
      <span className="between"><b>{'★'.repeat(r.stars)} · {r.name}</b><span className="muted">{at(r.at)}</span></span>
      {r.comment && <span dir="auto">{r.comment}</span>}
      {r.reply && <span className="muted" dir="auto">{tr('رد المحل')}: {r.reply}</span>}
      {r.hidden && <span className="pill warn">{tr('مخفي')}</span>}
    </li>)}
  </ul>;
  if (tab === 'notes') return !act.notes.length ? empty : <ul className="grid gap-2">
    {act.notes.map((n) => <li key={n.id} className="grid gap-1 small">
      <span className="between"><b>{tr(CRM_KINDS[n.kind] ?? n.kind)}{n.outcome ? ` · ${tr(CRM_OUTCOMES[n.outcome] ?? n.outcome)}` : ''}</b><span className="muted">{at(n.at)}</span></span>
      <span dir="auto">{n.body}</span>
      {n.by && <span className="muted">{n.by}</span>}
    </li>)}
  </ul>;
  return !act.audit?.length ? empty : <ul className="grid gap-2">
    {act.audit.map((a) => <li key={a.id} className="between small">
      <span>{tr(AUDIT_ACTIONS[a.action] ?? a.action)} · {tr(AUDIT_TABLES.find(([k]) => k === a.target_table)?.[1] ?? a.target_table)}{a.actor_name ? ` · ${a.actor_name}` : ''}</span>
      <span className="muted">{at(a.at)}</span>
    </li>)}
  </ul>;
}
