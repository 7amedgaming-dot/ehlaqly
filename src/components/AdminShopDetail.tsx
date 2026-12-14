'use client';
// The shop's side panel (Admin 2.0 §8): who owns it, how active it is, what is missing from its setup,
// its subscription and its last plan invoices. Read only; the actions stay in the shop card's «⋯» menu.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { call } from '@/lib/sb';
import { fmtCode, uiLocale } from '@/lib/i18n';
import { bookingWhatsApp } from '@/lib/phone';
import { useT } from '@/lib/prefs-context';
import { STATE } from './AdminDashboard';
import Icon from './Icon';

type Detail = {
  id: string; shop_code?: number; name: string; slug: string; area: string; created_at: string; deleted_at: string | null;
  is_verified: boolean; badge: boolean; admin_hidden: boolean; admin_suspended: boolean; main_shop_id: string | null; approval_status: string | null;
  owner: { name: string | null; phone: string | null; created_at: string | null; last_sign_in: string | null };
  subscription: { plan: string | null; state: string; period_end: string | null; trial_ends_at: string | null };
  team: number; chairs: number; branches: number; bookings_total: number; bookings_30d: number;
  last_booking_at: string | null; last_sale_at: string | null; rating_avg: number; rating_count: number;
  setup: { photo: boolean; hours: boolean; services: boolean; phone: boolean };
  invoices?: { id: string; number: number | null; plan: string; cycle: string; egp: number; status: string; created_at: string }[];
};

const num = (x: number | null | undefined) => (x ?? 0).toLocaleString(uiLocale());
const when = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' }) : '—';

export function AdminShopDetail({ shop, onClose }: { shop: string; onClose: () => void }) {
  const tr = useT();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setD(null); setErr(null);
    void call<Detail>('admin_shop_detail', { p_shop: shop }).then(setD).catch((e) => setErr((e as Error).message));
  }, [shop]);
  useEffect(() => {
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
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
        {d && <>
          <div className="chips">
            {d.deleted_at ? <span className="pill busy">{tr('ممسوح')}</span> : <span className={`pill ${d.is_verified ? 'ok' : 'warn'}`}>{tr(d.is_verified ? 'مفعّل' : 'مش مفعّل')}</span>}
            {d.badge && <span className="pill app"><Icon name="shield" size={13} />{tr('موثّق')}</span>}
            {d.admin_suspended && <span className="pill busy">{tr('المحل معلّق')}</span>}
            {d.admin_hidden && <span className="pill warn">{tr('المحل مخفي عن الزبائن')}</span>}
            {d.main_shop_id && <span className="pill">{tr('فرع')}</span>}
          </div>
          <dl className="kv">
            <dt>{tr('المنطقة')}</dt><dd>{d.area || '—'}</dd>
            <dt>{tr('اتسجّل')}</dt><dd>{when(d.created_at)}</dd>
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
