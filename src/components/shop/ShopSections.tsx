'use client';
import { usePrefs, useT } from '@/lib/prefs-context';
import { fmtNum } from '@/lib/i18n';
import { SERVICE_ICON } from '@/lib/catalog';
import Icon from '@/components/Icon';
import { hoursSummary, type DayHours } from '@/components/barber/HoursEditor';
import { BarberCard, type Barber } from '@/components/Favorites';
import type { PublicShop } from '@/components/LiveShop';

/** The read-only parts of a shop page (LiveShop): prices, facts and the barbers. */

const CHAIR_LABEL: Record<string, string> = { free: 'فاضي', busy: 'بيحلق', waiting: 'مستني زبون', off: 'استراحة' };

/** «الخدمات والأسعار»: one tile per service. */
export function ShopPrices({ services }: { services: PublicShop['services'] }) {
  const { t, prefs } = usePrefs();
  if (!services.length) return null;
  return (
    <section className="grid gap-2" aria-labelledby="svc-prices">
      <h2 id="svc-prices" className="h3">{t('الخدمات والأسعار')}</h2>
      <div className="price-grid">
        {services.map((sv) => (
          <div key={sv.key} className="price-tile">
            <Icon name={SERVICE_ICON[sv.key as keyof typeof SERVICE_ICON] ?? 'scissors'} size={20} />
            <b>{t(sv.name)}</b>
            <span className="num">{fmtNum(sv.price, prefs.lang)} {t('جنيه')}</span>
            <span className="muted small">{t('حوالي {min} دقيقة', { min: sv.duration_min })}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Place, hours, chairs, payment and loyalty; then Google's week hours when there are any. */
export function ShopFacts({ shop, address, week, googleWeek, loyaltyLine }: {
  shop: PublicShop; address?: string | null; week: DayHours[]; googleWeek?: string[] | null; loyaltyLine: string;
}) {
  const { t, prefs } = usePrefs();
  const freeNow = shop.chairs.filter((c) => c.status === 'free').length;
  return (
    <>
      <section className="card info-grid">
        <div className="info-item"><Icon name="pin" size={20} /><span><b>{t('المكان')}</b><span className="muted small">{address || shop.area || t('على الخريطة')}</span></span></div>
        <div className="info-item" id="shop-hours"><Icon name="clock" size={20} /><span><b>{t('المواعيد')}</b>{<span className="muted small">{hoursSummary(week, prefs.lang) || shop.hours || t('كلّم المحل')}</span>}</span></div>
        <div className="info-item"><Icon name="chair" size={20} /><span><b>{shop.chairs.length} {shop.chairs.length === 1 ? t('كرسي') : t('كراسي')}</b><span className="muted small">{shop.is_open ? (freeNow ? t('{freeNow} فاضي دلوقتي', { freeNow }) : t('{queue_len} في الدور', { queue_len: shop.queue_len })) : t('المحل مقفول')}</span></span></div>
        <div className="info-item"><Icon name="cash" size={20} /><span><b>{t('الدفع')}</b><span className="muted small">{['كاش', shop.pay?.vodafone && 'فودافون كاش', shop.pay?.instapay && 'إنستاباي', shop.pay?.card && 'فيزا'].filter(Boolean).map((x) => t(x as string)).join(' · ')}</span></span></div>
        {shop.loyalty10 && <div className="info-item"><Icon name="gift" size={20} /><span><b>{t('كارت الولاء')}</b><span className="muted small">{loyaltyLine}</span></span></div>}
      </section>

      {googleWeek && googleWeek.length > 0 && (
        <details className="card"><summary><b>{t('مواعيد الأسبوع')}</b> <span className="muted small">{t('(من Google)')}</span></summary>
          <ul className="week-hours">{googleWeek.map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}
    </>
  );
}

/** «الحلاقين»: the shop's barbers, or its chairs and their state when the barbers aren't loaded. */
export function ShopBarbers({ shop, barbers }: { shop: PublicShop; barbers: Barber[] }) {
  const t = useT();
  return (
    <section className="card grid gap-2">
      <b>{t('الحلاقين')}</b>
      {barbers.length
        ? barbers.map((b) => <BarberCard key={b.chair_id} b={b} open={shop.is_open} />)
        : shop.chairs.map((c) => (
          <div key={c.id} className="between small"><span><Icon name="user" size={16} /> {c.label ? <>{c.label} · </> : null}{c.barber}</span>
            <span className={`pill ${c.status === 'free' ? 'ok' : c.status === 'busy' ? 'busy' : c.status === 'waiting' ? 'warn' : 'off'}`}>
              {!shop.is_open ? '—' : c.status === 'off' && c.off_reason === 'out_of_service' ? t('عطلان') : t(CHAIR_LABEL[c.status])}</span></div>
        ))}
    </section>
  );
}
