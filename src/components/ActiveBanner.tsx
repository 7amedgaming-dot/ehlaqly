'use client';
import Link from 'next/link';
import { useApp } from '@/lib/store';
import { estimate, myTicket, myTickets, shopById } from '@/lib/queue';
import { waitText } from '@/lib/format';
import Icon from '@/components/Icon';

export default function ActiveBanner() {
  const { s, now } = useApp();
  const selected = myTicket(s);
  const t = myTickets(s).find((ticket) => ['queued', 'called', 'serving', 'done'].includes(ticket.status)) ?? selected;
  if (!t || !['queued', 'called', 'serving', 'done'].includes(t.status)) return null;
  const shop = shopById(s, t.shopId)!;
  const text =
    t.status === 'queued' ? `دورك بعد ${waitText(estimate(s, shop, now).starts[t.id] ?? 0)}`
    : t.status === 'called' ? 'دورك جه! الكرسي مستنيك'
    : t.status === 'serving' ? 'بتحلق دلوقتي'
    : 'خلصت، ادفع وقيّم';
  return (
    <Link href="/ticket" className="banner">
      <span className="banner-ico" aria-hidden="true"><Icon name={t.status === 'called' ? 'bell' : t.status === 'serving' ? 'scissors' : t.status === 'done' ? 'cash' : 'ticket'} size={22} /></span>
      <div style={{ flex: 1 }}><b>{text}</b><span>{shop.name} · رقم #{t.no}</span></div>
      <Icon name="chevron" size={22} />
    </Link>
  );
}
