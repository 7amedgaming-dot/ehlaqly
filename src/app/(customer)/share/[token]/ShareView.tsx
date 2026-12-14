'use client';
import Link from 'next/link';
import { directionsUrl } from '@/lib/maps';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { fmtCode, uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Shared = { shop: string; shop_code?: number | null; slug: string; area: string; lat: number | null; lng: number | null; scheduled_at: string | null;
  people: number; state: 'waiting' | 'confirmed' | 'called' | 'serving' | 'done' | 'ended'; expires_at: string };

const STATE: Record<Shared['state'], string> = {
  waiting: 'مستني تأكيد المحل', confirmed: 'الحجز متأكد', called: 'الدور جه', serving: 'بيحلق دلوقتي', done: 'خلص', ended: 'الحجز انتهى',
};

/** What a shared link shows: the shop, the time and the state. No name, phone, price, and no action. */
export default function ShareView({ token }: { token: string }) {
  const t = useT();
  const [s, setS] = useState<Shared | null | undefined>(undefined);
  useEffect(() => { void call<Shared | null>('booking_share_view', { p_token: token }).then(setS).catch(() => setS(null)); }, [token]);
  if (s === undefined) return <div className="c-pad"><div className="empty">{t('بنحمّل...')}</div></div>;
  if (s === null) return (
    <div className="c-pad grid gap-3">
      <div className="big-no"><Icon name="x" size={26} />{t('الرابط ده انتهى أو اتوقف.')}</div>
      <Link className="btn ghost" href="/">{t('افتح احلقلي')}</Link>
    </div>
  );
  const map = s.lat != null && s.lng != null ? directionsUrl(s.lat, s.lng) : null;
  return (
    <div className="c-pad grid gap-3">
      <section className="card grid gap-2">
        <span className="small muted">{t('حجز على احلقلي')}</span>
        <h1 className="h3">{s.shop}</h1>
        {s.shop_code != null && <span className="small muted">{t('كود المحل {code}', { code: fmtCode(s.shop_code) })}</span>}
        {s.area && <span className="muted">{s.area}</span>}
        <b className="row"><Icon name="clock" size={20} />{s.scheduled_at
          ? new Date(s.scheduled_at).toLocaleString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })
          : t('في الدور دلوقتي')}</b>
        <span>{t(STATE[s.state])}{s.people > 1 ? ' · ' + t('{n} أفراد', { n: s.people }) : ''}</span>
      </section>
      {map && <a className="btn ghost" href={map} target="_blank" rel="noreferrer"><Icon name="pin" size={20} />{t('مكان المحل على الخريطة')}</a>}
      <Link className="btn ghost" href={`/s/${s.slug}`}>{t('صفحة المحل')}</Link>
    </div>
  );
}
