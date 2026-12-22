'use client';
// Booking Rules V4 stage 2: how احلقلي bookings went (admin_booking_quality). One booking = one result, and every
// percentage says what it is out of. It only watches: no warning, ranking or block comes out of these numbers.
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { Loading } from '@/components/ui';
import { useT } from '@/lib/prefs-context';
import { fmtCode, uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';
import { adminPeriodDates, cairoToday } from '@/lib/admin-period';

type Numbers = Record<'total' | 'waiting' | 'live' | 'withdrawn' | 'rejected' | 'expired' | 'accepted' | 'auto' | 'answerable' | 'cancelled'
  | 'cancelled_customer' | 'cancelled_shop' | 'cancelled_other' | 'cancelled_unknown' | 'done' | 'no_show' | 'no_show_early' | 'no_show_arrived'
  | 'customer_late' | 'shop_late', number> & { objected?: number; objected_open?: number; objected_accepted?: number } & { reply_avg: number | null; reply_median: number | null };
type Shop = { id: string; name: string; code: number | null; requests: number; expired: number; shop_cancelled: number; missed: number; rejected: number;
  no_show: number; reply_median: number | null };
type Quality = { from: string; to: string; at: string; log_since: string | null; now: Numbers; before: Numbers; min_sample: number; shops: Shop[];
  all: { by_source: Record<string, number>; avg_wait_min: number | null; late_now: number };
  governorates: { code: string | null; name: string | null; total: number; done: number; expired: number; no_show: number }[];
  watch: Record<'one' | 'two' | 'three' | 'more' | 'paused' | 'paused_under_three', number>;
  filters: { governorates: { code: string; name: string }[] | null; plans: { key: string; name: string }[] | null } };

const PERIODS: [string, string][] = [['today', 'النهارده'], ['7', 'آخر 7 أيام'], ['30', 'آخر 30 يوم'], ['3m', 'آخر 3 شهور'], ['year', 'السنة دي'], ['custom', 'فترة مخصصة']];
const n = (x: number | null | undefined) => (x ?? 0).toLocaleString(uiLocale());
const pct = (part: number, whole: number) => whole ? `${Math.round((part / whole) * 100).toLocaleString(uiLocale())}%` : '—';

export default function AdminBookingQuality({ onPick }: { onPick: (status: string, from: string, to: string) => void }) {
  const t = useT();
  const [preset, setPreset] = useState('7');
  const [q, setQ] = useState(() => { const [from, to] = adminPeriodDates('7', cairoToday()); return { from, to, gov: '', plan: '' }; });
  const [got, setGot] = useState<{ q: typeof q; data?: Quality; err?: string }>();
  useEffect(() => {
    let live = true;
    void call<Quality>('admin_booking_quality', { p_from: q.from, p_to: q.to, p_governorate: q.gov || null, p_plan: q.plan || null })
      .then((data) => { if (live) setGot({ q, data }); }).catch((e) => { if (live) setGot({ q, err: (e as Error).message }); });
    return () => { live = false; };
  }, [q]);
  const current = got?.q === q ? got : undefined;
  const filters = got?.data?.filters;
  // a reply without the fields (an empty answer) shows nothing rather than breaking the page
  const d = current?.data?.now ? current.data : null;
  const x = d?.now;
  const came = x ? x.done + x.no_show : 0;
  // the booking log has no governorate or plan filter, so a filtered number would open the wrong rows
  const linked = !q.gov && !q.plan;
  const card = (icon: 'calendar' | 'check' | 'x' | 'clock' | 'alert', label: string, value: string, of: string, before: string, status?: string, warn = false) => {
    const body = <><Icon name={icon} size={20} /><b className="num">{value}</b><span>{label}</span><small className="muted">{of}</small>
      <small className="muted">{t('الفترة السابقة: {value}', { value: before })}</small></>;
    return status !== undefined && linked
      ? <button type="button" className={`kpi${warn ? ' warn' : ''}`} onClick={() => onPick(status, q.from, q.to)}>{body}</button>
      : <div className={`kpi${warn ? ' warn' : ''}`}>{body}</div>;
  };
  const outOf = (a: number, b: number) => t('{a} من {b}', { a: n(a), b: n(b) });
  const minutes = (v: number | null) => v == null ? '—' : t('{n} دقيقة', { n: n(v) });
  return (
    <section className="card grid gap-3 quality" aria-label={t('أداء الحجوزات')}>
      <div className="between wrap">
        <h2 className="h3 row"><Icon name="chart" size={22} />{t('أداء الحجوزات')}</h2>
        <div className="quality-filters">
          <select className="input sm" aria-label={t('الفترة')} value={preset} onChange={(e) => { const v = e.target.value; setPreset(v);
            if (v !== 'custom') { const [from, to] = adminPeriodDates(v, cairoToday()); setQ((p) => ({ ...p, from, to })); } }}>
            {PERIODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
          {preset === 'custom' && <>
            <input className="input sm" type="date" aria-label={t('من تاريخ')} value={q.from} max={q.to} onChange={(e) => { const from = e.target.value; if (from) setQ((p) => ({ ...p, from })); }} />
            <input className="input sm" type="date" aria-label={t('لحد تاريخ')} value={q.to} min={q.from} max={cairoToday()} onChange={(e) => { const to = e.target.value; if (to) setQ((p) => ({ ...p, to })); }} /></>}
          <select className="input sm" aria-label={t('المحافظة')} value={q.gov} onChange={(e) => { const gov = e.target.value; setQ((p) => ({ ...p, gov })); }}>
            <option value="">{t('كل المحافظات')}</option>{filters?.governorates?.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}</select>
          <select className="input sm" aria-label={t('الباقة')} value={q.plan} onChange={(e) => { const plan = e.target.value; setQ((p) => ({ ...p, plan })); }}>
            <option value="">{t('كل الباقات')}</option>{filters?.plans?.map((p) => <option key={p.key} value={p.key}>{t(p.name)}</option>)}</select>
        </div>
      </div>
      {!current && <Loading />}
      {current?.err && <p className="err" role="alert">{t(current.err)}</p>}
      {d && x && <>
        <p className="small muted">{t('حجوزات احلقلي بس، والمجموعة بتتحسب حجز واحد.')} · {t('آخر تحديث {at}', { at: new Date(d.at).toLocaleTimeString(uiLocale(), { timeStyle: 'short', timeZone: 'Africa/Cairo' }) })}</p>
        <div className="kpi-grid">
          {card('calendar', t('طلب حجز'), n(x.total), t('{n} لسه مفتوح', { n: n(x.waiting + x.live) }), n(d.before.total), '')}
          {card('check', t('المحل قبلها بنفسه'), pct(x.accepted - x.auto, x.answerable), outOf(x.accepted - x.auto, x.answerable), pct(d.before.accepted - d.before.auto, d.before.answerable))}
          {card('x', t('المحل رفضها'), pct(x.rejected, x.answerable), outOf(x.rejected, x.answerable), pct(d.before.rejected, d.before.answerable), 'rejected')}
          {card('clock', t('المحل ما ردّش عليها'), pct(x.expired, x.answerable), outOf(x.expired, x.answerable), pct(d.before.expired, d.before.answerable), 'expired', x.expired > 0)}
          {card('x', t('اتلغت بعد القبول'), pct(x.cancelled, x.accepted), outOf(x.cancelled, x.accepted), pct(d.before.cancelled, d.before.accepted), 'cancelled')}
          {card('alert', t('الزبون مجاش'), pct(x.no_show, came), outOf(x.no_show, came), pct(d.before.no_show, d.before.done + d.before.no_show), 'no_show')}
          {card('check', t('خلصوا'), n(x.done), t('{n} اتقبلت تلقائي', { n: n(x.auto) }), n(d.before.done), 'finished')}
          {card('clock', t('نص الطلبات اترد عليها خلال'), minutes(x.reply_median), t('المتوسط {n}', { n: minutes(x.reply_avg) }), minutes(d.before.reply_median))}
        </div>
        <div className="chips">
          {x.withdrawn > 0 && <span className="chip">{t('الزبون سحب الطلب قبل الرد')}: <b className="num">{n(x.withdrawn)}</b></span>}
          {x.cancelled_customer > 0 && <span className="chip">{t('لغاها الزبون')}: <b className="num">{n(x.cancelled_customer)}</b></span>}
          {x.cancelled_shop > 0 && <span className="chip">{t('لغاها المحل')}: <b className="num">{n(x.cancelled_shop)}</b></span>}
          {x.cancelled_other > 0 && <span className="chip">{t('لغتها الإدارة أو النظام')}: <b className="num">{n(x.cancelled_other)}</b></span>}
          {x.cancelled_unknown > 0 && <span className="chip">{t('مش معروف مين لغاها')}: <b className="num">{n(x.cancelled_unknown)}</b></span>}
          {!!x.objected && <span className="chip">{t('اعتراضات على الغياب: {n} (اتقبل {a}، مستني {w})', { n: n(x.objected), a: n(x.objected_accepted), w: n(x.objected_open) })}</span>}
          {x.customer_late > 0 && <span className="chip">{t('الزبون بلّغ إنه هيتأخر')}: <b className="num">{n(x.customer_late)}</b></span>}
          {x.shop_late > 0 && <span className="chip">{t('المحل بلّغ إنه هيتأخر')}: <b className="num">{n(x.shop_late)}</b></span>}
          {!!d.all?.late_now && <span className="chip">{t('متأخرة دلوقتي')}: <b className="num">{n(d.all.late_now)}</b></span>}
          {d.all?.avg_wait_min != null && <span className="chip">{t('متوسط الانتظار المتوقع (دقيقة)')}: <b className="num">{n(d.all.avg_wait_min)}</b></span>}
        </div>
        {(x.no_show_early > 0 || x.no_show_arrived > 0) && <p className="note warn"><Icon name="alert" size={18} /><span>
          {x.no_show_early > 0 && <>{t('{n} غياب اتسجّل قبل الميعاد وفترة السماح.', { n: n(x.no_show_early) })} </>}
          {x.no_show_arrived > 0 && t('{n} غياب والزبون كان مسجّل إنه وصل.', { n: n(x.no_show_arrived) })}</span></p>}
        <p className="small muted">{d.log_since
          ? t('مين لغى وإمتى اتسجّل الغياب متاحين من {day}. اللي قبل كده مش متسجّل.', { day: new Date(d.log_since).toLocaleDateString(uiLocale(), { dateStyle: 'medium', timeZone: 'Africa/Cairo' }) })
          : t('مين لغى وإمتى اتسجّل الغياب: لسه مفيش تسجيل.')}</p>

        <details><summary>{t('محلات محتاجة متابعة')} ({n(d.shops.length)})</summary>
          <p className="small muted">{t('محلات عندها {n} طلبات على الأقل وسابت طلبات من غير رد أو لغتها بعد القبول. الرفض مش محسوب عليها.', { n: n(d.min_sample) })}</p>
          {d.shops.length === 0 ? <p className="muted">{t('مفيش محلات في القايمة دي.')}</p> : <div className="table-wrap" tabIndex={0}><table className="table">
            <thead><tr><th>{t('المحل')}</th><th>{t('الطلبات')}</th><th>{t('من غير رد')}</th><th>{t('لغاها المحل')}</th><th>{t('النسبة')}</th></tr></thead>
            <tbody>{d.shops.map((s) => <tr key={s.id}><td><button type="button" className="chip" onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: s.id }))}>
              {s.name}{s.code != null && ` #${fmtCode(s.code)}`}</button></td><td className="num">{n(s.requests)}</td><td className="num">{n(s.expired)}</td><td className="num">{n(s.shop_cancelled)}</td>
              <td className="num"><b>{pct(s.missed, s.requests)}</b></td></tr>)}</tbody></table></div>}
        </details>
        {d.governorates.length > 0 && <details><summary>{t('الحجوزات حسب المحافظة')}</summary>
          <div className="table-wrap" tabIndex={0}><table className="table">
            <thead><tr><th>{t('المحافظة')}</th><th>{t('الطلبات')}</th><th>{t('خلصوا')}</th><th>{t('من غير رد')}</th><th>{t('مجاش')}</th></tr></thead>
            <tbody>{d.governorates.map((g) => <tr key={g.code ?? '-'}><td>{g.name ?? t('مش محددة')}</td><td className="num">{n(g.total)}</td><td className="num">{n(g.done)}</td>
              <td className="num">{n(g.expired)}</td><td className="num">{n(g.no_show)}</td></tr>)}</tbody></table></div></details>}
        <details><summary>{t('زباين غابوا آخر 30 يوم')}</summary>
          <p className="small muted">{t('للمتابعة بس. القاعدة الشغالة دلوقتي: 3 غيابات في 30 يوم بتوقف الحجز 7 أيام، والمجموعة بتتحسب بعدد أفرادها.')}</p>
          <div className="chips">
            {([['one', 'مرة'], ['two', 'مرتين'], ['three', '3 مرات'], ['more', 'أكتر من 3']] as const).map(([k, l]) => <span key={k} className="chip">{t(l)}: <b className="num">{n(d.watch[k])}</b></span>)}
            <span className="chip">{t('موقوفين دلوقتي')}: <b className="num">{n(d.watch.paused)}</b></span>
          </div>
          {d.watch.paused_under_three > 0 && <p className="note warn"><Icon name="alert" size={18} /><span>{t('{n} موقوفين وهما غابوا أقل من 3 حجوزات (حجز مجموعة).', { n: n(d.watch.paused_under_three) })}</span></p>}
        </details>
      </>}
    </section>
  );
}
