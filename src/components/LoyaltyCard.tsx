'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { usePrefs, useT } from '@/components/PrefsProvider';
import { call, hasSession, sbAvailable } from '@/lib/sb';

export type LoyaltyRule = { every?: number; reward?: 'free_service' | 'percent' | 'amount'; value?: number };

/** The gift on a first service of this price; mirrors loyalty_gift in the database (display and prefill only). */
export function loyaltyGift({ reward = 'free_service', value = 0 }: LoyaltyRule, price: number) {
  const g = reward === 'percent' ? Math.round((price * value) / 100) : reward === 'amount' ? value : price;
  return Math.max(0, Math.min(price, g));
}

/** The shop's loyalty rule in words (R13.4): which visit, and what the gift on its first service is. */
export function useLoyaltyText() {
  const { t, prefs } = usePrefs();
  const n = (value: number) => value.toLocaleString(prefs.lang === 'ar' ? 'ar-EG' : 'en');
  return ({ every = 10, reward = 'free_service', value = 0 }: LoyaltyRule) =>
    reward === 'percent' ? t('الزيارة رقم {n}: خصم {v} ٪ على أول خدمة', { n: n(every), v: n(value) })
      : reward === 'amount' ? t('الزيارة رقم {n}: خصم {v} جنيه على أول خدمة', { n: n(every), v: n(value) })
        : t('الزيارة رقم {n}: أول خدمة ببلاش', { n: n(every) });
}

/** A stamp card: one circle per visit, filled for each finished visit; the last one is the gift (R13.4). */
export function Stamps({ stamps, freeNext, shop, rule = {} }: { stamps: number; freeNext: boolean; shop?: string; rule?: LoyaltyRule }) {
  const { t, prefs } = usePrefs();
  const n = (value: number) => value.toLocaleString(prefs.lang === 'ar' ? 'ar-EG' : 'en');
  const every = rule.every ?? 10;
  const text = useLoyaltyText();
  return (
    <div className={`loyalty${freeNext ? ' free' : ''}`} role="group" aria-label={t('أختام الولاء {stamps} من {total}', { stamps: n(stamps), total: n(every) })}>
      <div className="between">
        <b className="row"><Icon name="gift" size={20} />{shop ? t('كارت {shop}', { shop }) : t('كارت الولاء')}</b>
        <span className="small">{freeNext ? t('الزيارة الجاية عليها الهدية!') : t('{stamps} من {total} · فاضل {left}', { stamps: n(stamps), total: n(every), left: n(every - 1 - stamps) })}</span>
      </div>
      <div className="stamps">
        {Array.from({ length: every }, (_, i) => (
          <span key={i} className={`stamp${i < stamps ? ' on' : ''}${i === every - 1 ? ' gift' : ''}`} aria-hidden="true">
            {i === every - 1 ? <Icon name="gift" size={16} /> : i < stamps ? <Icon name="check" size={14} /> : null}
          </span>
        ))}
      </div>
      <span className="muted small">{text(rule)}</span>
    </div>
  );
}

/** On the customer's home: every shop where they collect stamps. */
export default function MyLoyalty() {
  const t = useT();
  const [cards, setCards] = useState<({ shop: string; slug: string; stamps: number; free_next: boolean } & LoyaltyRule)[]>([]);
  useEffect(() => {
    if (!sbAvailable) return;
    void hasSession().then((yes) => { if (yes) call<typeof cards>('my_loyalty').then(setCards).catch(() => {}); });
  }, []);
  if (!cards.length) return null;
  return (
    <section className="grid gap-2" aria-label={t('كروت الولاء')}>
      {cards.map((c) => <Link key={c.slug} href={`/s/${c.slug}`} className="loyalty-link"><Stamps stamps={c.stamps} freeNext={c.free_next} shop={c.shop} rule={c} /></Link>)}
    </section>
  );
}
