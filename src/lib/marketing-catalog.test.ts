import { describe, expect, it } from 'vitest';
import * as catalog from './marketing-catalog';

describe('marketing catalog', () => {
  it('holds package contents only: prices come from the server', () => {
    expect(catalog.SOCIAL_PACKAGES.map(p => p.tier)).toEqual(['START', 'GROWTH', 'PRO']);
    expect(catalog.SOCIAL_PACKAGES.some(p => 'monthlyPrice' in p)).toBe(false);
    expect(Object.keys(catalog)).not.toContain('quoteAdvertising');
  });
  it('builds a WhatsApp message with the order reference and final price', () => {
    const o = { ref: 'MZ-7', kind: 'bundle' as const, tier: 'PRO', price_egp: 15000, duration_days: 30 };
    expect(catalog.orderMessage(o, false)).toBe('أهلاً بفريق MEDIA ZONE، عملت طلب تسويق من إحلقلي رقم MZ-7: تسويق شامل PRO — 15000 جنيه — 30 يوم.');
    expect(catalog.orderMessage(o, true)).toContain('MZ-7: Full marketing PRO — 15000 EGP — 30 days.');
  });
});
