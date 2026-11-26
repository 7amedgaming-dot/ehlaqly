'use client';
import Link from 'next/link';
import { useT } from '@/components/PrefsProvider';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { BarberAvatar, FavButton, type Barber } from '@/components/Favorites';
import { DAY_NAME, WEEK } from '@/components/barber/HoursEditor';
import { call } from '@/lib/sb';

type Public = Barber & { shop: { id: string; slug: string; name: string; area: string; rating_avg: number; rating_count: number;
  is_open: boolean; badge: boolean; bookable: boolean } };

/** A barber's page: who they are, what they do, their days off, and booking with them at their shop. */
export default function BarberPage({ id, preview = false }: { id: string; preview?: boolean }) {
  const t = useT();
  const [b, setB] = useState<Public | null | undefined>(undefined);
  useEffect(() => { void call<Public | null>(preview ? 'barber_public_preview' : 'barber_public', { p_chair: id }).then(setB).catch(() => setB(null)); }, [id, preview]);

  const shopHref = b && (preview ? '/barber/preview/shop/' : '/s/') + b.shop.slug;
  if (b === undefined) return <div className="c-pad"><div className="empty" aria-busy="true">بنفتح صفحة الحلاق...</div></div>;
  if (!b) return <div className="c-pad"><div className="empty">الحلاق ده مش متاح دلوقتي.<Link className="btn sm" href={preview ? "/barber" : "/explore"}>{t(preview ? "ارجع للوحة المحل" : "شوف الحلاقين القريبين")}</Link></div></div>;

  return (
    <div className="c-pad">
      <Link href={shopHref!} className="back"><Icon name="arrowBack" size={20} />{b.shop.name}</Link>

      <section className="barber-hero">
        <BarberAvatar b={b} size={96} />
        <div className="grid gap-1" style={{ flex: 1, minWidth: 0 }}>
          <h1 className="title big">{b.barber}</h1>
          <Link href={shopHref!} className="row small">
            <Icon name="store" size={16} />{b.shop.name}{b.shop.badge && <span className="badge-ok"><Icon name="shield" size={14} />موثّق</span>}
          </Link>
          <span className="row small">
            <span className="rate"><Icon name="star" size={16} />{b.shop.rating_count ? Number(b.shop.rating_avg).toFixed(1) : 'جديد'}</span>
            <span className="muted">تقييم المحل ({b.shop.rating_count})</span>
          </span>
        </div>
      </section>
      {!preview && <div className="row"><FavButton shopId={b.shop.id} chairId={b.chair_id} /></div>}

      {b.bio && <p className="card">{b.bio}</p>}

      <section className="card info-grid">
        {b.experience_years != null && <div className="info-item"><Icon name="scissors" size={20} /><span><b>{b.experience_years.toLocaleString('ar-EG')} سنين خبرة</b></span></div>}
        <div className="info-item"><Icon name="clock" size={20} /><span><b>الإجازة</b>
          <span className="muted small">{b.days_off.length ? WEEK.filter((d) => b.days_off.includes(d)).map((d) => DAY_NAME[d]).join(' · ') : 'شغال كل أيام المحل'}</span></span></div>
        {b.off_today && <div className="info-item"><Icon name="alert" size={20} /><span><b>إجازة النهارده</b><span className="muted small">احجز معاه يوم تاني</span></span></div>}
      </section>

      {b.skills.length > 0 && (
        <section className="card grid gap-2"><b>بيتميّز في</b>
          <div className="row flex-wrap">{b.skills.map((s) => <span key={s} className="pill app">{s}</span>)}</div>
        </section>
      )}

      <section className="card grid gap-2"><b>الخدمات</b>
        <div className="row flex-wrap">{b.services.map((s) => <span key={s.key} className="pill">{s.name}</span>)}</div>
        <span className="muted small">الأسعار أسعار المحل، وهتشوفها قبل ما تحجز.</span>
      </section>

      {preview ? null : b.shop.bookable
        ? <Link className="btn xl" href={`/s/${b.shop.slug}?barber=${b.chair_id}#book`}><Icon name="ticket" size={20} />احجز مع {b.barber}</Link>
        : <p className="note warn"><span>المحل ده مش بياخد حجوزات من احلقلي دلوقتي.</span></p>}
    </div>
  );
}
