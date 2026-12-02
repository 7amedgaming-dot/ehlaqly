'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { usePrefs, useT } from '@/components/PrefsProvider';
import { call, hasSession, sbAvailable } from '@/lib/sb';

/** A stamp card: 10 circles, filled for each finished visit; the 10th is the free one. */
export function Stamps({ stamps, freeNext, shop }: { stamps: number; freeNext: boolean; shop?: string }) {
  const { t, prefs } = usePrefs();
  const n = (value: number) => value.toLocaleString(prefs.lang === 'ar' ? 'ar-EG' : 'en');
  return (
    <div className={`loyalty${freeNext ? ' free' : ''}`} role="group" aria-label={t('أختام الولاء {stamps} من {total}', { stamps: n(stamps), total: n(10) })}>
      <div className="between">
        <b className="row"><Icon name="gift" size={20} />{shop ? t('كارت {shop}', { shop }) : t('كارت الولاء')}</b>
        <span className="small">{freeNext ? t('الحلاقة الجاية ببلاش!') : t('{stamps} من {total} · فاضل {left}', { stamps: n(stamps), total: n(10), left: n(9 - stamps) })}</span>
      </div>
      <div className="stamps">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className={`stamp${i < stamps ? ' on' : ''}${i === 9 ? ' gift' : ''}`} aria-hidden="true">
            {i === 9 ? <Icon name="gift" size={16} /> : i < stamps ? <Icon name="check" size={14} /> : null}
          </span>
        ))}
      </div>
      <span className="muted small">{t('٩ زيارات والعاشرة ببلاش')} · {t('أول خدمة في الزيارة العاشرة ببلاش.')}</span>
    </div>
  );
}

/** On the customer's home: every shop where they collect stamps. */
export default function MyLoyalty() {
  const t = useT();
  const [cards, setCards] = useState<{ shop: string; slug: string; stamps: number; free_next: boolean }[]>([]);
  useEffect(() => {
    if (!sbAvailable) return;
    void hasSession().then((yes) => { if (yes) call<typeof cards>('my_loyalty').then(setCards).catch(() => {}); });
  }, []);
  if (!cards.length) return null;
  return (
    <section className="grid gap-2" aria-label={t('كروت الولاء')}>
      {cards.map((c) => <Link key={c.slug} href={`/s/${c.slug}`} className="loyalty-link"><Stamps stamps={c.stamps} freeNext={c.free_next} shop={c.shop} /></Link>)}
    </section>
  );
}
