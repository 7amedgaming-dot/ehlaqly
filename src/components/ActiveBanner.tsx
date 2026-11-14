'use client';
import Link from 'next/link';
import { useApp } from '@/lib/store';
import { estimate, myTicket, shopById } from '@/lib/queue';
import { waitText } from '@/lib/format';

export default function ActiveBanner() {
  const { s, now } = useApp();
  const t = myTicket(s);
  if (!t || !['queued', 'called', 'serving', 'done'].includes(t.status)) return null;
  const shop = shopById(s, t.shopId)!;
  const text =
    t.status === 'queued' ? `دورك بعد ${waitText(estimate(s, shop, now).starts[t.id] ?? 0)}`
    : t.status === 'called' ? 'دورك جه! الكرسي مستنيك'
    : t.status === 'serving' ? 'بتحلق دلوقتي'
    : 'خلصت، ادفع وقيّم';
  return (
    <Link href="/ticket" className="banner">
      <span className="banner-ico" aria-hidden="true">{t.status === 'called' ? '🔔' : t.status === 'serving' ? '✂️' : t.status === 'done' ? '💵' : '🎫'}</span>
      <div style={{ flex: 1 }}><b>{text}</b><span>{shop.name} · رقم #{t.no}</span></div>
      <span aria-hidden="true">←</span>
    </Link>
  );
}
