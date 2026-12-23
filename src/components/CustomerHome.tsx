'use client';
import IosBookingActions from '@/components/IosBookingActions';
import Link from 'next/link';
import PromotionSlot from './PromotionSlot';
import { useEffect, useState, type ReactNode } from 'react';
import { useSession } from '@/lib/session';
import { svcList } from '@/lib/catalog';
import ActiveBanner from '@/components/ActiveBanner';
import Icon from '@/components/Icon';
import NearbyBarbers from '@/components/NearbyBarbers';
import RateLastVisit from '@/components/RateVisit';
import { call, hasSession, sbAvailable } from '@/lib/sb';
import { myBookings } from '@/lib/my-bookings';
import { usePrefs, useT } from '@/lib/prefs-context';
import { fmtNum } from '@/lib/i18n';
import { rebookLink, usualBarber, usualLink } from '@/lib/rebook';

type Last = { shop: string; slug: string; tab: string; services: string[][]; people: number; finished_at: string | null;
  barber?: string | null; barber_id?: string | null };

/** «احجز تاني»: the last finished visit (real data). Booking again re-checks prices and times on the shop page. */
function BookAgain() {
  const { t, prefs } = usePrefs();
  const [last, setLast] = useState<Last | null>(null);
  const [usual, setUsual] = useState<(Last & { visits: number }) | null>(null);   // decision 85 «حلاقي المعتاد»
  const [remind, setRemind] = useState<number | null>(null);   // decision 88: the customer's own period, null = off
  useEffect(() => {
    if (!sbAvailable) return;
    void hasSession().then(async (yes) => {
      if (!yes) return;
      void call<number | null>('my_haircut_reminder').then(setRemind).catch(() => setRemind(null));
      const list = await myBookings<Last>().catch(() => []);
      if (list.some((b) => b.tab === 'upcoming' || b.tab === 'in_progress')) return;   // already has one
      setLast(list.find((b) => b.tab === 'completed') ?? null);
      setUsual(usualBarber(list));
    });
  }, []);
  if (!last) return null;
  const days = last.finished_at ? Math.floor((Date.now() - new Date(last.finished_at).getTime()) / 86400000) : null;
  const due = days != null && days >= (remind ?? 21);
  const what = last.people > 1 ? t('{n} أفراد', { n: last.people }) : svcList(last.services[0], t);
  return (
    <section className={`again hero-card${due ? ' due' : ''}`} aria-label={t('احجز تاني')}>
      <div className="again-head"><Icon name={due ? 'bell' : 'clock'} size={20} /><b>{due ? t('جه وقت الحلاقة!') : t('احجز زي آخر مرة')}</b></div>
      <span className="muted">{last.shop} · {what}{days != null ? t(' · {v0}', { v0: t('من {n} يوم', { n: fmtNum(days, prefs.lang) }) }) : ''}</span>
      <Link className="btn" href={rebookLink(last.slug, last.services)}>{t('احجز تاني في')}{' '}{last.shop}</Link>
      {usual?.barber_id && usual.barber && (
        <Link className="btn ghost" href={usualLink(usual.slug, usual.barber_id, usual.services)}>
          <Icon name="user" size={18} />{t('احجز عند حلاقك المعتاد: {name}', { name: usual.barber })}{usual.slug !== last.slug ? ` · ${usual.shop}` : ''}
        </Link>
      )}
      <label className="between small"><span>{t('فكّرني أحلق كل')}</span>
        <select className="input" style={{ maxWidth: 140 }} value={remind ?? ''} aria-label={t('فكّرني أحلق كل')}
          onChange={(e) => { const v = e.target.value ? Number(e.target.value) : null;
            void call<number | null>('my_haircut_reminder_set', { p_days: v }).then(setRemind).catch(() => undefined); }}>
          <option value="">{t('من غير تذكير')}</option>
          {[14, 21, 28, 35, 45].map((d) => <option key={d} value={d}>{t('{n} يوم', { n: fmtNum(d, prefs.lang) })}</option>)}
        </select>
      </label>
    </section>
  );
}

/**
 * Customer home (Ehlaqly 2.0, decisions 80 and 82): area and notifications on top, «هتحلق فين النهارده؟» with the
 * search, the running booking, two big cards («أقرب حلاق ليك» and «احجز تاني»), then the real barbers near them with
 * rating / available now / price in one row. Every figure comes from the server.
 */
export default function CustomerHome({ explore = false, first }: { explore?: boolean; first?: ReactNode }) {
  const t = useT();
  const { me } = useSession();
  const hour = new Date().getHours();
  const hello = hour < 12 ? t('صباح الخير') : t('مساء الخير');

  return (
    <div className={explore ? 'c-pad explore-page compact-home' : 'c-pad compact-home'}>
      {!explore && <span className="muted small home-hi">{me.name ? t('{hello} يا {name}', { hello, name: me.name }) : hello}</span>}
      <NearbyBarbers
        title={explore ? t('احجز دورك عند الحلاق') : t('هتحلق فين النهارده؟')}
        top={<><ActiveBanner /><IosBookingActions />{!explore && <PromotionSlot />}</>}
        hero={explore ? undefined : <BookAgain />} first={first} />
      {!explore && <RateLastVisit />}
    </div>
  );
}
