'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, hasSession, sbAvailable } from '@/lib/sb';

/** A stamp card: 10 circles, filled for each finished visit; the 10th is the free one. */
export function Stamps({ stamps, freeNext, shop }: { stamps: number; freeNext: boolean; shop?: string }) {
  return (
    <div className={`loyalty${freeNext ? ' free' : ''}`} role="group" aria-label={`كارت الولاء: ${stamps} من 10`}>
      <div className="between">
        <b className="row"><Icon name="gift" size={20} />{shop ? `كارت ${shop}` : 'كارت الولاء'}</b>
        <span className="small">{freeNext ? 'الحلاقة الجاية ببلاش!' : `${stamps} من 10 · فاضل ${9 - stamps}`}</span>
      </div>
      <div className="stamps">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className={`stamp${i < stamps ? ' on' : ''}${i === 9 ? ' gift' : ''}`} aria-hidden="true">
            {i === 9 ? <Icon name="gift" size={16} /> : i < stamps ? <Icon name="check" size={14} /> : null}
          </span>
        ))}
      </div>
      <span className="muted small">كل حلاقة بتخلص عن طريق احلقلي بختم. العاشرة ببلاش (أول خدمة).</span>
    </div>
  );
}

/** On the customer's home: every shop where they collect stamps. */
export default function MyLoyalty() {
  const [cards, setCards] = useState<{ shop: string; slug: string; stamps: number; free_next: boolean }[]>([]);
  useEffect(() => {
    if (!sbAvailable) return;
    void hasSession().then((yes) => { if (yes) call<typeof cards>('my_loyalty').then(setCards).catch(() => {}); });
  }, []);
  if (!cards.length) return null;
  return (
    <section className="grid gap-2" aria-label="كروت الولاء">
      {cards.map((c) => <Link key={c.slug} href={`/s/${c.slug}`} className="loyalty-link"><Stamps stamps={c.stamps} freeNext={c.free_next} shop={c.shop} /></Link>)}
    </section>
  );
}
