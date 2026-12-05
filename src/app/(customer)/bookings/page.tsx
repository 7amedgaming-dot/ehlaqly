'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/components/PrefsProvider';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, hasSession, sbAvailable } from '@/lib/sb';
import { useLive } from '@/lib/live';
import { svcList } from '@/lib/catalog';
import { rebookLink } from '@/lib/rebook';

type Tab = 'upcoming' | 'in_progress' | 'completed' | 'cancelled';
type Booking = {
  request_id: string; booking_no?: number | null; shop: string; slug: string; area: string; people: number; status: string; tab: Tab;
  numbers: number[]; services: string[][]; styles: (string | null)[]; barber: string | null; price: number;
  scheduled_at: string | null; requested_at: string; finished_at: string | null; reject_reason: string | null;
};
const TABS: { k: Tab; l: string; i: string }[] = [
  { k: 'upcoming', l: 'القادمة', i: 'clock' }, { k: 'in_progress', l: 'شغالة', i: 'scissors' },
  { k: 'completed', l: 'خلصت', i: 'check' }, { k: 'cancelled', l: 'اتلغت', i: 'x' },
];
const STATUS: Record<string, { t: string; c: string }> = {
  requested: { t: 'قيد التأكيد', c: 'warn' }, booked: { t: 'ميعاد مؤكد', c: 'ok' }, queued: { t: 'في الدور', c: 'ok' },
  called: { t: 'دورك جه', c: 'busy' }, serving: { t: 'بتحلق دلوقتي', c: 'app' }, done: { t: 'خلصت', c: 'ok' }, paid: { t: 'خلصت', c: 'ok' },
  cancelled: { t: 'اتلغى', c: 'off' }, rejected: { t: 'المحل اعتذر', c: 'off' }, expired: { t: 'المحل ما ردش', c: 'off' }, no_show: { t: 'مجتش', c: 'off' },
};
const svc = (keys: string[]) => svcList(keys);
const when = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/** «حجوزاتي»: every real booking of the signed-in customer, live, in four tabs. */
export default function MyBookings() {
  const t = useT();
  const [signed, setSigned] = useState<boolean | null>(null);
  const [list, setList] = useState<Booking[] | null>(null);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (!sbAvailable) { setSigned(false); return; } void hasSession().then(setSigned); }, []);
  const load = useCallback(async () => {
    if (!signed) return;
    try { setList(await call<Booking[]>('my_bookings')); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, [signed]);
  useLive(load, [{ table: 'mine' }], 30000, !!signed);
  useEffect(() => { void load(); }, [load]);
  // open on the tab that has something, the first time
  useEffect(() => {
    if (!list) return;
    if (!list.some((b) => b.tab === 'upcoming')) {
      const first = TABS.find((t) => list.some((b) => b.tab === t.k));
      if (first) setTab(first.k);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list === null]);

  if (signed === null) return <div className="c-pad"><div className="empty" aria-busy="true">{t('بنفتح...')}</div></div>;
  if (!signed) {
    return (
      <div className="c-pad">
        <h1 className="title">{t('حجوزاتي')}</h1>
        <div className="empty-ico"><Icon name="ticket" size={40} /><span>{t('ادخل بحسابك عشان تشوف حجوزاتك.')}</span>
          <Link className="btn sm" href="/login?as=customer&next=/bookings">{t('دخول')}</Link></div>
      </div>
    );
  }
  const shown = (list ?? []).filter((b) => b.tab === tab);
  const count = (k: Tab) => (list ?? []).filter((b) => b.tab === k).length;

  return (
    <div className="c-pad">
      <h1 className="title">{t('حجوزاتي')}</h1>
      <div className="tool-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.k} role="tab" aria-selected={tab === t.k} className={`tool-tab${tab === t.k ? ' on' : ''}`} onClick={() => setTab(t.k)}>
            <Icon name={t.i} size={18} />{t.l}{count(t.k) ? <span className="num"> ({count(t.k).toLocaleString(uiLocale())})</span> : null}
          </button>
        ))}
      </div>
      {err && <p className="err">{err}</p>}
      {!list ? <div className="empty" aria-busy="true">{t('بنجيب حجوزاتك...')}</div>
        : !shown.length ? (
          <div className="empty-ico"><Icon name="ticket" size={40} />
            <span>{tab === 'upcoming' ? t('مفيش حجوزات جاية.') : tab === 'in_progress' ? t('مفيش حلاقة شغالة دلوقتي.') : tab === 'completed' ? t('لسه مفيش زيارات خلصت.') : t('مفيش حجوزات اتلغت.')}</span>
            {tab === 'upcoming' && <Link className="btn sm" href="/explore">{t('احجز دلوقتي')}</Link>}
          </div>
        ) : shown.map((b) => {
          const keys = [...new Set(b.services.flat())];
          const st = STATUS[b.status] ?? { t: b.status, c: 'off' };
          return (
            <article key={b.request_id} className="card grid gap-2 booking-card">
              <div className="between">
                <b className="row"><Icon name="store" size={18} />{b.shop}</b>
                <span className={`pill ${st.c}`}>{st.t}</span>
              </div>
              {b.booking_no != null && <span className="small">{t('رقم الحجز')} <strong className="num">{b.booking_no.toLocaleString(uiLocale())}</strong></span>}
              <span className="small muted">{b.scheduled_at ? t('ميعاد: {v0}', { v0: when(b.scheduled_at) }) : t('اتطلب: {v0}', { v0: when(b.requested_at) })}{b.barber ? t(' · الحلاق: {barber}', { barber: b.barber }) : ''}</span>
              <span className="small">{b.people > 1 ? t('{people} أفراد', { people: b.people }) + ' · ' : ''}{keys.length ? svc(keys) : t('بتتحدد مع الحلاق')}</span>
              <div className="between">
                <span className="num"><b>{b.price.toLocaleString(uiLocale())}</b> {t('جنيه')}</span>
                {b.numbers.length > 0 && <span className="num tk-mini">{t('رقم')} {b.numbers.map((n) => `#${n}`).join(' و')}</span>}
              </div>
              {b.reject_reason && <span className="small muted">{t('السبب:')} {b.reject_reason}</span>}
              <div className="actions two">
                <Link className="btn ghost" href={`/r/${b.request_id}`}><Icon name="ticket" size={18} />{b.tab === 'completed' || b.tab === 'cancelled' ? t('التفاصيل') : t('تابع الحجز')}</Link>
                <Link className="btn" href={b.tab === 'completed' || b.tab === 'cancelled' ? rebookLink(b.slug, b.services) : `/s/${b.slug}`}>
                  <Icon name="plus" size={18} />{b.tab === 'completed' || b.tab === 'cancelled' ? t('احجز تاني') : t('المحل')}</Link>
              </div>
            </article>
          );
        })}
    </div>
  );
}
