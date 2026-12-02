'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/components/Icon';
import { call, hasSession, sbAvailable } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';

import { uiLocale } from '@/lib/format';
type Ids = { shops: string[]; chairs: string[] };
let cache: Promise<Ids | null> | null = null;
/** Which shops and barbers the signed-in customer saved (one request per page load). */
const myIds = () => (cache ??= hasSession().then((yes) => (yes ? call<Ids>('my_favorite_ids') : null)).catch(() => null));

/** Heart button: save a shop (no chair) or one of its barbers. Signs in first when needed. */
export function FavButton({ shopId, chairId, label = true }: { shopId: string; chairId?: string | null; label?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!sbAvailable) return;
    void myIds().then((ids) => { if (ids) setOn(chairId ? ids.chairs.includes(chairId) : ids.shops.includes(shopId)); });
  }, [shopId, chairId]);
  const flip = async () => {
    if (!(await hasSession())) { router.push(`/login?as=customer&next=${encodeURIComponent(location.pathname)}`); return; }
    setBusy(true);
    try {
      await call('favorite_set', { p_shop: shopId, p_chair: chairId ?? null, p_on: !on });
      setOn(!on);
      cache = null;
    } catch { /* stays as it was */ }
    setBusy(false);
  };
  return (
    <button type="button" className={`fav-btn${on ? ' on' : ''}`} aria-pressed={on} disabled={busy} onClick={flip}
      aria-label={on ? t('شيل من المفضلة') : t('ضيف للمفضلة')}>
      <Icon name="heart" size={18} />{label && (on ? t('في المفضلة') : t('المفضلة'))}
    </button>
  );
}

export type Barber = {
  chair_id: string; barber: string; status: string; bio: string; photo_url: string | null; skills: string[];
  experience_years: number | null; days_off: number[]; off_today: boolean; services: { key: string; name: string }[];
};
const STATUS: Record<string, string> = { free: 'فاضي', busy: 'بيحلق', waiting: 'مستني زبون', off: 'مش موجود' };

export function BarberAvatar({ b, size = 52 }: { b: Pick<Barber, 'photo_url' | 'barber'>; size?: number }) {
  const t = useT();
  return b.photo_url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img className="barber-ava" src={b.photo_url} alt={t('صورة {barber}', { barber: b.barber })} width={size} height={size} style={{ width: size, height: size }} />
    : <span className="barber-ava empty" style={{ width: size, height: size }} aria-hidden="true"><Icon name="user" size={Math.round(size / 2)} /></span>;
}

/** One barber in the shop's list: photo, name, what they are good at, and whether they are free now. */
export function BarberCard({ b, open }: { b: Barber; open: boolean }) {
  const t = useT();
  return (
    <Link href={`/b/${b.chair_id}`} className="barber-card">
      <BarberAvatar b={b} />
      <span className="grid gap-0.5" style={{ flex: 1, minWidth: 0 }}>
        <b>{b.barber}</b>
        <span className="muted small ellipsis">{b.off_today ? t('إجازة النهارده')
          : [b.experience_years ? `${b.experience_years.toLocaleString(uiLocale())} سنين خبرة` : '', ...b.skills.slice(0, 3)].filter(Boolean).join(' · ') || t('حلاق في المحل')}</span>
      </span>
      {open && !b.off_today && <span className={`pill ${b.status === 'free' ? 'ok' : b.status === 'busy' ? 'busy' : b.status === 'waiting' ? 'warn' : 'off'}`}>{STATUS[b.status]}</span>}
      <Icon name="chevron" size={18} />
    </Link>
  );
}

type Fav = { shop_id: string; slug: string; shop: string; area: string; rating_avg: number; rating_count: number; is_open: boolean;
  photo: string | null; chair_id: string | null; barber: string | null; barber_photo: string | null; available: boolean };

/** «المفضلة» on the account page: saved shops and barbers, one tap to open or book. */
export function MyFavorites() {
  const t = useT();
  const [list, setList] = useState<Fav[] | null>(null);
  useEffect(() => { void call<Fav[]>('my_favorites').then(setList).catch(() => setList([])); }, []);
  if (!list) return null;
  return (
    <section className="card grid gap-2" aria-label={t('المفضلة')}>
      <b className="row"><Icon name="heart" size={20} />{t('المفضلة')}</b>
      {!list.length && <span className="muted small">{t('لما تعجبك محل أو حلاق، دوس على القلب وهيظهر هنا.')}</span>}
      {list.map((f) => (
        <Link key={`${f.shop_id}-${f.chair_id ?? ''}`} href={f.chair_id ? `/b/${f.chair_id}` : `/s/${f.slug}`} className={`barber-card${f.available ? '' : ' off'}`}>
          {f.chair_id ? <BarberAvatar b={{ photo_url: f.barber_photo, barber: f.barber ?? '' }} size={44} />
            : <span className="barber-ava empty" style={{ width: 44, height: 44 }} aria-hidden="true"><Icon name="store" size={22} /></span>}
          <span className="grid gap-0.5" style={{ flex: 1, minWidth: 0 }}>
            <b>{f.chair_id ? f.barber : f.shop}</b>
            <span className="muted small ellipsis">{f.chair_id ? t('في {shop}', { shop: f.shop }) : f.area}{!f.available ? ` ${t('· مش متاح دلوقتي')}` : f.is_open ? ` ${t('· مفتوح')}` : ` ${t('· مقفول')}`}</span>
          </span>
          <Icon name="chevron" size={18} />
        </Link>
      ))}
    </section>
  );
}
