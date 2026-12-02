'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { BarberAvatar, FavButton, type Barber } from '@/components/Favorites';
import { DAY_NAME, WEEK } from '@/components/barber/HoursEditor';
import { call } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';

import { Loading } from '@/components/ui';
import { uiLocale } from '@/lib/format';
type Public = Barber & { shop: { id: string; slug: string; name: string; area: string; rating_avg: number; rating_count: number;
  is_open: boolean; badge: boolean; bookable: boolean } };

/** A barber's page: who they are, what they do, their days off, and booking with them at their shop. */
export default function BarberPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const [b, setB] = useState<Public | null | undefined>(undefined);
  useEffect(() => { void call<Public | null>('barber_public', { p_chair: id }).then(setB).catch(() => setB(null)); }, [id]);

  if (b === undefined) return <div className="c-pad"><Loading label="بنفتح صفحة الحلاق..." /></div>;
  if (!b) return <div className="c-pad"><div className="empty">{t('الحلاق ده مش متاح دلوقتي.')}<Link className="btn sm" href="/explore">{t('شوف الحلاقين القريبين')}</Link></div></div>;

  return (
    <div className="c-pad">
      <Link href={`/s/${b.shop.slug}`} className="back"><Icon name="arrowBack" size={20} />{b.shop.name}</Link>

      <section className="barber-hero">
        <BarberAvatar b={b} size={96} />
        <div className="grid gap-1" style={{ flex: 1, minWidth: 0 }}>
          <h1 className="title big">{b.barber}</h1>
          <Link href={`/s/${b.shop.slug}`} className="row small">
            <Icon name="store" size={16} />{b.shop.name}{b.shop.badge && <span className="badge-ok"><Icon name="shield" size={14} />{t('موثّق')}</span>}
          </Link>
          <span className="row small">
            <span className="rate"><Icon name="star" size={16} />{b.shop.rating_count ? Number(b.shop.rating_avg).toFixed(1) : t('جديد')}</span>
            <span className="muted">{t('تقييم المحل (')}{b.shop.rating_count})</span>
          </span>
        </div>
      </section>
      <div className="row"><FavButton shopId={b.shop.id} chairId={b.chair_id} /></div>

      {b.bio && <p className="card">{b.bio}</p>}

      <section className="card info-grid">
        {b.experience_years != null && <div className="info-item"><Icon name="scissors" size={20} /><span><b>{b.experience_years.toLocaleString(uiLocale())} {t('سنين خبرة')}</b></span></div>}
        <div className="info-item"><Icon name="clock" size={20} /><span><b>{t('الإجازة')}</b>
          <span className="muted small">{b.days_off.length ? WEEK.filter((d) => b.days_off.includes(d)).map((d) => DAY_NAME[d]).join(' · ') : t('شغال كل أيام المحل')}</span></span></div>
        {b.off_today && <div className="info-item"><Icon name="alert" size={20} /><span><b>{t('إجازة النهارده')}</b><span className="muted small">{t('احجز معاه يوم تاني')}</span></span></div>}
      </section>

      {b.skills.length > 0 && (
        <section className="card grid gap-2"><b>{t('بيتميّز في')}</b>
          <div className="row flex-wrap">{b.skills.map((s) => <span key={s} className="pill app">{s}</span>)}</div>
        </section>
      )}

      <section className="card grid gap-2"><b>{t('الخدمات')}</b>
        <div className="row flex-wrap">{b.services.map((s) => <span key={s.key} className="pill">{s.name}</span>)}</div>
        <span className="muted small">{t('الأسعار أسعار المحل، وهتشوفها قبل ما تحجز.')}</span>
      </section>

      {b.shop.bookable
        ? <Link className="btn xl" href={`/s/${b.shop.slug}?barber=${b.chair_id}#book`}><Icon name="ticket" size={20} />{t('احجز مع')} {b.barber}</Link>
        : <p className="note warn"><span>{t('المحل ده مش بياخد حجوزات من احلقلي دلوقتي.')}</span></p>}
    </div>
  );
}
