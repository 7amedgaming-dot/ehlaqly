'use client';
import Icon from '@/components/Icon';
import type { DeskInfo } from './ReceiptDesk';
import { SITE } from '@/lib/site';
import { useT } from '@/components/PrefsProvider';

import { uiLocale } from '@/lib/format';
const n = (x: number) => x.toLocaleString(uiLocale());

/** The ready message «ابعت لينك محلي» opens WhatsApp with: name, a few prices, hours, the booking link. */
export function shopShareText(info: DeskInfo, slug: string): string {
  const prices = info.services.filter((s) => s.offered && s.price > 0).sort((a, b) => a.price - b.price).slice(0, 4)
    .map((s) => `• ${s.name}: ${n(s.price)} جنيه`);
  return [
    `✂️ ${info.name}${info.area ? ` · ${info.area}` : ''}`,
    ...(prices.length ? ['', ...prices] : []),
    ...(info.hours ? ['', `🕒 ${info.hours}`] : []),
    '', 'احجز دورك من غير ما تستنى:', `${SITE}/s/${slug}?r=1`,
  ].join('\n');
}

/**
 * «ابعت لينك محلي» (U-2.5): WhatsApp opens on the barber's phone with the message ready; nothing is
 * sent by itself. The printable price list with a QR lives in «QR والشاشة» on the system plans.
 */
export default function ShareShop({ info, slug }: { info: DeskInfo | null; slug: string }) {
  const t = useT();
  if (!info) return null;
  const text = shopShareText(info, slug);
  return (
    <section className="card grid gap-2">
      <h2 className="desk-h"><Icon name="share" size={22} />{t('ابعت لينك محلك')}</h2>
      <span className="muted small">{t('بيفتح واتساب برسالة جاهزة فيها الأسعار والمواعيد ولينك الحجز. إنت اللي بتختار تبعتها لمين.')}</span>
      <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><Icon name="chat" size={18} />{t('ابعت على واتساب')}</a>
    </section>
  );
}
